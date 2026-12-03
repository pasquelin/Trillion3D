// A graph's texture read as the HLOD bake makes it (the compiler's `graph.wgsl`, run here as the
// shader reads it) and as the runtime makes it (`samplingReadWgsl`'s footprint read): for a
// texture placed by its UV transform, both hand their filter the same coordinate and the same
// footprint, the bake its slot's wraps — the texture as the runtime reads it, through the words the
// host translates it to (`bakeGraph`) and the records the compiler packs them in (`surfaces.rs`'s
// `pack_graph`, written here as it writes them).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import { Texture } from '../../../../../sdk-core/src/world/texture/texture.ts'
import { shaderRun } from '../../texture/shaderRun.fixture.ts'
import { samplingWords, TRANSFORM_WORDS } from '../../texture/sampling.ts'
import { samplingReadWgsl } from '../../virtual/atlas/atlasReadWgsl.ts'
import { PAGE_HEADER_WORDS, PAGE_TRANSFORM_WORD } from '../../virtual/page/pageTable.ts'
import { TILE_POOL_WGSL } from '../../virtual/wgsl.ts'
import { bakeGraph } from './bakeProgram.ts'

/** The compiler's graph reads, as it ships them. */
const GRAPH_WGSL = readFileSync(
  new URL(
    '../../../../../asset-compiler-rust/src/hlod/flatten/bake/gpu/graph.wgsl',
    import.meta.url,
  ),
  'utf8',
)

type Read = (...args: unknown[]) => unknown

/** The bits of `value` as a 32-bit float. */
const bits = (value: number) => new Uint32Array(new Float32Array([value]).buffer)[0]

/** The bake's read of the one slot of `texture`'s graph at `uv` over `dx`, `dy`: what it hands
 *  its filter — the chain, the wraps, the coordinate and the footprint. */
function bakeRead(texture: Texture, uv: number[], dx: number[], dy: number[]) {
  const g = material.graph('surface')
  const read = g.textureSample(texture, {})
  g.output('baseColor', g.channel(read, 'rgb'))
  const wire = bakeGraph({ graph: g, textures: { [read.node]: { image: 'a.png' } } })
  assert.ok('drawn' in wire)
  const [slot] = wire.drawn.textures
  const wraps = ['repeat', 'clamp', 'mirror']
  const word = wraps.indexOf(slot.wrapS) | (wraps.indexOf(slot.wrapT) << 2)
  const [a, b, c, d, e, f] = slot.transform.map(bits)
  const program = shaderRun<Record<string, Read>>(GRAPH_WGSL, ['graph_texture'], {
    materials: [
      [7, word, a, b],
      [c, d, e, f],
    ],
    graph_slots: 0,
    NONE: 0xffffffff,
    GRAPH_SLOT_RECORDS: 2,
    // The bake's own structures (`shade.wgsl`, `texture.wgsl`), as the filter is handed them.
    Transform: (linear: unknown, offset: unknown) => ({ linear, offset }),
    Footprint: (across: number[], down: number[]) => ({ across, down }),
    filtered: (chain: number, modes: number[], at: number[], f: Record<string, number[]>) => ({
      chain,
      modes,
      at,
      ...f,
    }),
  })
  return program.graph_texture(0, uv, dx, dy) as Record<string, number[]>
}

/** The runtime's read of `texture` at `uv` over `dx`, `dy`: what its footprint read hands the
 *  tile read — the coordinate and the footprint through the transform its sampling words carry. */
function runtimeRead(texture: Texture, uv: number[], dx: number[], dy: number[]) {
  const words = samplingWords(texture)
  const pages = new Array(64).fill(0)
  // Slot 0's header: the transform where the page table writes it (`PAGE_TRANSFORM`).
  const at = PAGE_HEADER_WORDS + PAGE_TRANSFORM_WORD
  for (let i = 0; i < TRANSFORM_WORDS; i++) pages[at + i] = words[1 + i]
  const program = shaderRun<Record<string, Read>>(
    samplingReadWgsl('color', TILE_POOL_WGSL),
    ['colorFootprint'],
    {
      colorPages: pages,
      tileRead: (_: unknown, at: number[], across: number[], down: number[]) => ({
        at,
        across,
        down,
      }),
    },
  )
  return program.colorFootprint(0, { sampling: words[0] }, uv, dx, dy, true) as Record<
    string,
    number[]
  >
}

/** Each number of `values` to five places. */
const near = (values: number[]) => values.map((value) => Math.round(value * 1e5) / 1e5)

test('a graph texture placed by its transform is read by the bake at the coordinate and over the footprint the runtime reads it', () => {
  const texture = new Texture()
  Object.assign(texture, { wrapS: 'mirror', wrapT: 'clamp', rotation: 0.3 })
  texture.repeat.set(2, 3)
  texture.offset.set(0.25, 0.5)
  const [uv, dx, dy] = [
    [0.3, 0.7],
    [0.01, 0.002],
    [-0.003, 0.02],
  ]
  const bake = bakeRead(texture, uv, dx, dy)
  const runtime = runtimeRead(texture, uv, dx, dy)
  for (const key of ['at', 'across', 'down'])
    assert.deepEqual(near(bake[key]), near(runtime[key]), key)
  assert.notDeepEqual(near(runtime.at), near(uv), 'the transform moves the coordinate')
  assert.deepEqual(bake.modes, [2, 1], 'its wraps, along u then v')
  assert.equal(bake.chain, 7)
})
