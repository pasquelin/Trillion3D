// The shadow raster's fragment (`render/renderRasterWgsl.ts`) does no work a fragment's word does not need:
// an unmasked row — whose `maskKeep` keeps every fragment at its first test — reads no page, and a
// depth no greater than the pool's word already held writes nothing (`pagedShadowPoolAtomicMax`): a word
// only grows, so it ends the max of every depth drawn into it, whatever their order. A sun's
// clipmap leaves out, before any page is touched, the tested caster whose nearest point lies past the
// sun's far-shadow distance along the main view, unless its object casts far shadows. The occlusion
// culling skips what a map's pyramid hides: its build and its test, run as shipped.
import { mulberry32 } from '../../../../../math/src/sequence/random.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { functionsOf, wgslConstants } from '../../../materials/texture/shaderRule.fixture.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { FLAG_MASK } from '../../../visibility/types.ts'
import { pagedShadowBindingsWgsl } from '../../../lighting/shadows/pagedShadow/resources.ts'
import {
  PAGED_SHADOW_RENDER_RASTER_FRAGMENT_SPECS,
  pagedShadowRenderRasterWgsl,
} from './render/renderRasterWgsl.ts'
import { pagedShadowRenderSoftwareWgsl } from './render/renderSoftwareWgsl.ts'
import { maskGraphSets } from '../../../gpu/core/engineShaders.mask.fixture.ts'
import { wgslModule } from '../../../../../math/src/wgsl/assemble.ts'
import { SUNS_LAYOUT } from '../../../lighting/shadows/pagedShadow/layout.fixture.ts'
import { CODE } from './rasterSkips.fixture.ts'

const LAYOUT = SUNS_LAYOUT

test('an unmasked row reads no page in the fragment: maskKeep keeps it whole', () => {
  const vertex = functionsOf(CODE, ['pagedShadowRenderVs']),
    fragment = functionsOf(CODE, ['pagedShadowRenderFs'])
  assert.ok(vertex.includes(`out.masked=page.flags&${FLAG_MASK}u;`))
  assert.ok(
    fragment.includes('if(in.masked!=0u&&!maskKeep(pages[in.row],in.uv,1.0,gx,gy)){discard;}'),
  )
  assert.equal(fragment.match(/pages\[/g)?.length, 1, 'the one page read, behind the flag')
  // maskKeep's first test: a row without the mask flag keeps the fragment, whatever it holds.
  const { maskKeep } = shaderRun<{
    maskKeep: (page: object, uv: number[], a: number, dx: number[], dy: number[]) => boolean
  }>(CODE, ['maskKeep'], {})
  const unmasked = new Proxy(
    { flags: 0xffffffff & ~FLAG_MASK },
    {
      get: (page, key) => {
        if (key !== 'flags') throw new Error(`read ${String(key)}`)
        return page.flags
      },
    },
  )
  assert.equal(maskKeep(unmasked, [0, 0], 1, [0, 0], [0, 0]), true)
})

test('a masked caster’s dither is read at the map’s virtual pixel, whatever page holds the texel', () => {
  const masks = maskGraphSets().shadow
  const hardware = pagedShadowRenderRasterWgsl(LAYOUT, masks)
  assert.ok(
    functionsOf(hardware, ['pagedShadowRenderFs']).includes(
      'maskKeepAt(pages[in.row],in.uv,1.0,gx,gy,pagedShadowRenderMapPixel(in.clip,pagedShadowRenderWindowMip(in.window)))',
    ),
  )
  // The software raster gives the page's first texel plus the pixel’s offset, at its centre.
  assert.ok(
    functionsOf(pagedShadowRenderSoftwareWgsl(LAYOUT, masks), ['pixelKeeps']).includes(
      'maskKeepAt(page,cut.at.xy,1.0,cut.ddx,cut.ddy,vec2f(pagedShadowRecordFirstPage(swGroup)*128u+vec2u(pixel))+vec2f(0.5))',
    ),
  )
  const { pagedShadowRenderMapPixel } = shaderRun<{
    pagedShadowRenderMapPixel(clip: number[], mip: number): number[]
  }>(CODE, ['pagedShadowRenderMapPixel'], wgslConstants(CODE))
  const at = (clip: number[], mip: number) => Array.from(pagedShadowRenderMapPixel(clip, mip))
  // \`clip\` is the map's UV times w (\`pagedShadowRenderClip\`): its centre is UV 0.5, its corners 0 and 1.
  assert.deepEqual(at([0.5, 0.5, 0.5, 1], 0), [(16384 - 1) / 2 + 0.5, (16384 - 1) / 2 + 0.5])
  assert.deepEqual(at([0.5, 0.5, 0.5, 1], 1), [(8192 - 1) / 2 + 0.5, (8192 - 1) / 2 + 0.5])
  assert.deepEqual(at([0, 0, 0.5, 1], 0), [0.5, 0.5], 'the map’s top left corner')
  assert.deepEqual(at([1, 1, 0.5, 1], 0), [16384 - 0.5, 16384 - 0.5], 'its bottom right')
  assert.deepEqual(
    at([2, 1, 0.5, 4], 0),
    at([0.5, 0.25, 0.5, 1], 0),
    'a perspective map’s w divides',
  )
})

test('the pool max writes only a greater depth, and every word ends the max of its depths', () => {
  const pool = wgslModule(
    pagedShadowBindingsWgsl(1, PAGED_SHADOW_RENDER_RASTER_FRAGMENT_SPECS, LAYOUT),
  )
  const accessor = functionsOf(pool, ['pagedShadowPoolAtomicMax'])
  const parts = [...accessor.matchAll(/^ case \d+u:\{(.*)\}$/gm)].map((m) => m[1])
  assert.ok(parts.length >= 2, 'a part a slice at least')
  for (const body of parts)
    assert.match(body, /^if\(atomicLoad\(&(\w+)\[i\]\)<value\)\{atomicMax\(&\1\[i\],value\);\}$/)
  // The body run on random depths in random orders: the word, and the writes it took.
  let writes = 0
  const rand = mulberry32(5)
  for (let round = 0; round < 200; round++) {
    const word = [0]
    const run = shaderRun<{ join: (value: number) => void }>(
      `fn join(value:u32){${parts[0].replace(/\w+\[i\]/g, 'word[0]')}}`,
      ['join'],
      {
        word,
        atomicLoad: (p: { get: () => number }) => p.get(),
        atomicMax: (p: { get: () => number; set: (v: number) => void }, v: number) => (
          writes++,
          p.set(Math.max(p.get(), v))
        ),
      },
    )
    const depths = Array.from({ length: 1 + Math.floor(rand() * 40) }, () =>
      Math.floor(rand() * 2 ** 32),
    )
    writes = 0
    let rises = 0,
      best = 0
    for (const d of depths) {
      if (d > best) {
        rises++
        best = d
      }
      run.join(d)
    }
    assert.equal(word[0], best, 'the max of the depths')
    assert.equal(writes, rises, 'a write per new greatest depth, none else')
  }
})
