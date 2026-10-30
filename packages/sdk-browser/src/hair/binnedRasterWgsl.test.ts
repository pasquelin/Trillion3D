// The text of the compute raster's programs against the bindings the bind groups hold (`binnedRaster.test.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { binnedWgsl } from './binnedWgsl.ts'
import { HAIR_RASTER_SLOTS } from './binnedRasterPass.ts'
import { rasterWgsl } from './rasterWgsl.ts'

/** The names of the module-level variables of `code` bound at each binding of group 1. */
function variablesAt(code: string) {
  const at = new Map<number, string>()
  for (const m of code.matchAll(/@group\(1\) @binding\((\d+)\) var(?:<[^>]*>)? (\w+)/g))
    at.set(Number(m[1]), m[2]!)
  return at
}

/** The names of the variables `entry` reaches, through the functions it calls. */
function reached(code: string, entry: string, names: ReadonlySet<string>) {
  const bodies = new Map<string, string>()
  for (const m of code.matchAll(/\bfn (\w+)\(/g)) {
    let depth = 0
    let start = -1
    for (let i = code.indexOf('{', m.index); i < code.length; i++) {
      if (code[i] === '{') {
        if (depth++ === 0) start = i
      } else if (code[i] === '}' && --depth === 0) {
        bodies.set(m[1]!, code.slice(start, i + 1))
        break
      }
    }
  }
  const done = new Set<string>()
  const found = new Set<string>()
  const visit = (fn: string) => {
    if (done.has(fn)) return
    done.add(fn)
    // Without its comments, and a field of a value (inst.ids) is not the variable of its name.
    const body = (bodies.get(fn) ?? '').replace(/\/\/.*$/gm, '')
    for (const name of names) if (new RegExp(`(?<![.\\w])${name}\\b`).test(body)) found.add(name)
    for (const callee of bodies.keys()) if (new RegExp(`\\b${callee}\\(`).test(body)) visit(callee)
  }
  visit(entry)
  return found
}

test('each kernel binds exactly the variables its entry reaches', () => {
  const code = binnedWgsl(4, false)
  const naive = rasterWgsl(4, false)
  const at = variablesAt(code)
  assert.deepEqual(
    [...at.keys()].sort((a, b) => a - b),
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  )
  const names = new Set([...at.values()].filter((n) => !['large', 'largeArgs'].includes(n)))
  const entries = {
    depthGrid: ['hairDepthGrid', code],
    reset: ['hairTileClear', code],
    classify: ['hairClassify', code],
    bin: ['hairBin', code],
    compact: ['hairTileCompact', code],
    tile: ['hairTileRaster', code],
    naive: ['hairRaster', naive],
  } as const
  for (const [kernel, [entry, source]] of Object.entries(entries)) {
    const variables = variablesAt(source)
    const all = new Set([...variables.values()])
    const want = [...reached(source, entry, all)]
      .map((n) => [...variables].find(([, v]) => v === n)![0])
      .sort((a, b) => a - b)
    const slots = [...HAIR_RASTER_SLOTS[kernel as keyof typeof HAIR_RASTER_SLOTS]].sort(
      (a, b) => a - b,
    )
    assert.deepEqual(slots, want, `${kernel} (${entry})`)
  }
  assert.ok(names.size > 0)
})

test('the binning counts, lists, allocates and writes in order, behind barriers, and bins the width of a ribbon', () => {
  const code = binnedWgsl(8, false)
  const bin = code.slice(code.indexOf('fn hairBin('), code.indexOf('var<workgroup> cellTotal'))
  const order = [
    'binRibbon(ribbon,segment,nearest,binner,COUNTED)',
    'let allocated=',
    'binRibbon(ribbon,segment,nearest,binner,WRITTEN)',
  ]
  order.reduce((from, text) => {
    const at = bin.indexOf(text, from)
    assert.ok(at > from, text)
    return at
  }, 0)
  assert.equal(
    bin.split('workgroupBarrier()').length - 1,
    4,
    'a barrier between the phases and before the next batch',
  )
  // The tile is chosen by the counts, whole chunks apart: the segment that crosses is the first of the new tile.
  assert.ok(code.includes('let first=(total-1u)&~(CHUNK-1u);'))
  // The ribbon's two triangles are binned by the cells of each row they span, not by the spine alone.
  assert.ok(
    code.includes('rowSpan(a0,b0,c0,y0,y0+ts)') && code.includes('rowSpan(a1,b1,c1,y0,y0+ts)'),
  )
  assert.ok(!code.includes('DDA'))
  // A cell behind every opaque pixel of its cell is not binned.
  assert.ok(code.includes('if(nearest<atomicLoad(&grid[cell])){return;}'))
  // The cell of a tile takes 16 bits an axis, and the tile past the room is not made.
  assert.ok(code.includes('(cell%tp.cells.x)|((cell/tp.cells.x)<<16u)'))
  assert.ok(code.includes('if(tile<tp.maxTiles){'))
})

test('the shaders use no reserved word and no backtick, and the tile raster clips to its tile', () => {
  for (const code of [binnedWgsl(2, false), binnedWgsl(8, true), rasterWgsl(4, false)]) {
    // The raster's own text (from its constants on), apart from the shared blocks before it.
    assert.ok(!code.slice(code.indexOf('struct TileParams')).includes('`'))
    for (const word of ['meta', 'loop', 'target', 'filter'])
      assert.ok(!new RegExp(`\\b(var|let) ${word}\\b`).test(code), word)
  }
  const raster = binnedWgsl(4, false)
  const kernel = raster.slice(raster.indexOf('fn hairTileRaster('))
  assert.ok(kernel.indexOf('clipBox=') < kernel.indexOf('drawRibbon('))
  assert.ok(kernel.includes('vec2u(lane-prim*share,0u),vec2u(share,1u)'))
  // The fill keeps to the clip box in rows and columns, and an absent clip is the whole image.
  assert.match(rasterWgsl(4, false), /clipBox\.w-1u\)/)
  assert.match(rasterWgsl(4, false), /clipBox\.z-1u\)/)
  assert.match(
    rasterWgsl(4, false),
    /var<private> clipBox:vec4u=vec4u\(0u,0u,0xffffffffu,0xffffffffu\)/,
  )
})
