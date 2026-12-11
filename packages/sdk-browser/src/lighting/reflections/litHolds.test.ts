// The last lit image a scene hit takes in place of the cache's light (`reflectionLitHolds`, `rayLightWgsl.ts`), run in JavaScript by
// `shaderRun`: it reads the texel the last image showed the hit's surface in (`reflectionPastShown`) — the pixel beside the one its place
// lies in where that one held another surface, as the antialiasing's jitter moves a small surface's edge —, weighed by the vignette; none
// where none of the nine showed it. The light it takes is a mover's where the hit's surface moves by itself (`reflectionMover`), which
// the ray's fresh texel carries (`reflectionAnswerMoves`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { reflectionRayLightWgsl } from './rayLightWgsl.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'

const SIZE = [96, 64]
const IDENTITY = new Mat(Array.from(IDENTITY_MATRIX4))

/** What the hit at the centre of the screen takes, the last image having shown its surface as `shown` says, its place in texel
 *  (48, 32), its surface moving by itself where `moving`; the texels the lit image was read at, the screen points asked whether
 *  their surface moves, and whether the answer of a ray that met it after that read is told a mover's (`mover`, `missed` for one
 *  that met nothing); `vignette` the weight of its place against the screen's border, at the pixel's noise of a half. */
function holds(shown: { texel: number[]; shown: boolean }, moving = false, vignette = 1) {
  const read: number[][] = []
  const asked: number[][] = []
  const run = shaderRun<{
    reflectionLitHolds: (at: number[], N: number[], noise: number) => number[]
    reflectionAnswerMoves: (hit: boolean) => boolean
  }>(wgslModule(reflectionRayLightWgsl(1)), ['reflectionLitHolds', 'reflectionAnswerMoves'], {
    reflectionView: {
      traced: [1, 0, 0, 0],
      viewProj: IDENTITY,
      light: [0, 0.01, 0, 0],
      radiance: [...SIZE, 0, 1],
    },
    view: { viewport: [...SIZE, 0, 0] },
    hizOpaqueDepth: () => 0.5,
    worldAt: () => [0, 0, 0.5],
    surfaceLinearDepth: () => 1,
    reflectionLinearDepth: () => 1,
    viewToEye: () => [0, 0, 1],
    reflectionPast: () => ({ pixel: [48.5, 32.5], z: 0.5, valid: true }),
    reflectionHitVignette: () => vignette,
    reflectionPastShown: () => shown,
    reflectionLitAt: (texel: number[]) => (read.push(texel), [2, 2, 2]),
    reflectionMovesAt: (S: number[]) => (asked.push([S[0]!, S[1]!]), moving),
  })
  const light = run.reflectionLitHolds([0, 0, 0.5], [0, 0, 1], 0.5)
  return {
    light,
    read,
    asked,
    mover: run.reflectionAnswerMoves(true),
    missed: run.reflectionAnswerMoves(false),
  }
}

test('a scene hit takes the lit image at the texel the last image showed its surface in, the one beside its place where that one held another', () => {
  const beside = holds({ texel: [49, 32], shown: true })
  assert.deepEqual(beside.read, [[49, 32]])
  assert.deepEqual(beside.light, [2, 2, 2, 1])
  // None of the nine showed it: no lit image, nothing read.
  const none = holds({ texel: [48, 32], shown: false })
  assert.deepEqual([none.light, none.read], [[0, 0, 0, 0], []])
})

test('near the screen’s border the lit image is taken at its vignette’s share whatever the pixel’s noise, never by a coin toss; at the border, none', () => {
  // A weight of a quarter under a noise of a half: taken, its weight the share its caller blends it by (`borderShare.test.ts`).
  assert.deepEqual(holds({ texel: [49, 32], shown: true }, false, 0.25).light, [2, 2, 2, 0.25])
  assert.deepEqual(holds({ texel: [49, 32], shown: true }, false, 0).light, [0, 0, 0, 0])
})

test('the light a hit takes from the lit image is a mover’s where the surface at its place moves by itself, the ray’s answer told so where it met it; a still one’s, or none taken, never is', () => {
  const moving = holds({ texel: [49, 32], shown: true }, true)
  assert.deepEqual(moving.asked, [[48, 32]], 'its own place on the screen asked')
  assert.deepEqual([moving.mover, moving.missed], [true, false])
  assert.equal(holds({ texel: [49, 32], shown: true }).mover, false, 'a still surface')
  const unshown = holds({ texel: [48, 32], shown: false }, true)
  assert.deepEqual([unshown.mover, unshown.asked], [false, []], 'no lit image taken')
})
