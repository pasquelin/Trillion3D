// A local light's one tap (`pagedShadowLocalTap`, `traceTapWgsl.ts`), the reference's one
// `SamplePagedShadowMapLocal`, the share of a light the mask holds no lane for: the stored depth of
// the texel the receiver falls on, at the map's finest mip, lowered by the ray start, against the
// receiver's own.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { wgslConstants } from '../../../../materials/texture/shaderRule.fixture.ts'
import { Mat } from '../../../../materials/texture/shaderRunMatrix.fixture.ts'
import { pagedShadowSunsProjectionWgsl } from '../../../../modules/shadows/kit.fixture.ts'
import { pagedShadowLayout } from '../layout.ts'
import { pagedShadowSampleMapLocalWgsl } from '../sampleMapWgsl.ts'
import { wgslFn } from '../../../../../../math/src/wgsl/decl.ts'
import { wgslModule } from '../../../../../../math/src/wgsl/assemble.ts'

// The tap's one caller, the read of a local map no mask lane holds; the constants of a projection pass.
const POOL = wgslFn('pagedShadowPoolLoad', [], 'fn pagedShadowPoolLoad(t:vec2u,slice:u32)->u32{return 0u;}')
const CODE = wgslModule(pagedShadowSampleMapLocalWgsl(POOL))
const K = wgslConstants(
  pagedShadowSunsProjectionWgsl(pagedShadowLayout({ coverMode: 'suns', fullMapCapacity: 127, sunMapCapacity: 35 })),
)
/** A perspective map: depth −0.5 a unit of view depth (`lightViewToClip[2][2]`). */
const CLIP = new Mat([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -0.5, 0, 0, 0, -0.1, 1])

/** The tap over a map whose stored depth is 0.6, the receiver at clip depth 0.2 (`mapPoint` w 2); the mips
 *  it reads are told. */
function tap() {
  const read: number[] = []
  const run = shaderRun<{
    pagedShadowLocalTap(...a: unknown[]): {
      shadowFactor: number
      rayCount: number
      occluderDistance: number
    }
  }>(CODE, ['pagedShadowLocalTap'], {
    ...K,
    pagedShadowView: { viewToClip: CLIP, viewPixels: [1920, 1080, 0, 0] },
    pagedShadowProjectionOf: () => ({ finestMip: 2, lightViewToClip: CLIP }),
    pagedShadowReadMap: (_h: unknown, _uv: number[], mip: number) => (
      read.push(mip),
      { valid: true, depth: 0.6, mapTexelXY: [0, 0], mapTexelPos: [0.25, 0.75], mipLevel: 3 }
    ),
  })
  const m = { handle: { id: 0 }, mapPoint: [0.5, 0.5, 0.4, 2], pInMap: [3, 0, 4] }
  return { run, m, read }
}

test('the tap is lit where the stored depth, lowered by the ray start, does not pass the receiver', () => {
  const { run, m, read } = tap()
  const at = (start: number) => run.pagedShadowLocalTap(m, start)
  // The stored depth 0.6 lies nearer the light than the receiver at 0.2: in shadow, a ray count of one.
  const shadowed = at(0)
  assert.deepEqual([shadowed.shadowFactor, shadowed.rayCount], [0, 1])
  assert.ok(shadowed.occluderDistance > 0, 'how far the occluder lies')
  // A ray start of 2 lifts the receiver 2 · 0.5 / 2 = 0.5 in depth: 0.6 − 0.5 = 0.1, behind the receiver.
  assert.equal(at(2).shadowFactor, 1)
  assert.equal(at(-2).shadowFactor, 0, 'a negative start is none')
  assert.deepEqual(read, [2, 2, 2], 'always the finest mip, 2')
})

test('a receiver no page maps is lit and traces no ray', () => {
  const run = shaderRun<{
    pagedShadowLocalTap(...a: unknown[]): { shadowFactor: number; rayCount: number }
  }>(CODE, ['pagedShadowLocalTap'], {
    ...K,
    pagedShadowView: { viewToClip: CLIP, viewPixels: [1920, 1080, 0, 0] },
    pagedShadowProjectionOf: () => ({ finestMip: 0, lightViewToClip: CLIP }),
    pagedShadowReadMap: () => ({ valid: false }),
  })
  const m = { handle: { id: 0 }, mapPoint: [0.5, 0.5, 0.4, 2], pInMap: [3, 0, 4] }
  const none = run.pagedShadowLocalTap(m, 0)
  assert.deepEqual([none.shadowFactor, none.rayCount], [1, 0])
})
