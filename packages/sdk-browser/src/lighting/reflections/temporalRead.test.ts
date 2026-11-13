// How the reflections' accumulation reads a history in the last image (`temporalHistory`, run in JavaScript by `shaderRun`): the
// texels it loads and what it makes of them — a still view's point, on a texel's centre, takes that texel alone, any other its four
// bilinearly —, each kept where it holds the surface the read expects, a hit's history's where it holds its mirror.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { REFLECTION_TEMPORAL_WGSL } from './temporalWgsl.ts'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { perspectiveProjection } from '../../../../math/src/projection/camera.ts'
import { multiplyMatrix4 } from '../../../../math/src/matrix/matrix4.ts'
import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'

type Vec2 = [number, number]
type Read = { radiance: number[]; moment: number; count: number; valid: boolean; still: boolean }

const SIZE: Vec2 = [64, 32]
/** The depth of the points the tests read, in metres from the eye. */
const DEPTH = 10
/** A history texel as the stand-ins below tell it: its grey radiance, whether it holds, its moment, its count, its depth. */
type Texel = [number, number, number, number, number]
/** The history the tests write: texel (x, y) of radiance 1 + x + y / 100, moment 0.5, seven images, at the depth `DEPTH`. */
const field = ([x, y]: number[]): Texel => [1 + x + y / 100, 1, 0.5, 7, DEPTH]

/** The view the reads run under, every word the read's text takes as the frame writes it (`viewWrite.ts`): the last image's drawn
 *  size, no jitter, the setting's twelve images, its clamp, its history threshold of 3 % and its range, and a perspective's slab —
 *  a device depth `z` lies `1 / z` metres away (`reflectionLinearOfDevice`: its `A` none, its `B` one). */
const VIEW = {
  radiance: [...SIZE, 0, 0],
  jitter: [0, 0, 0, 0],
  denoise: [12, 1, 0.03, 10],
  slab: [0.01, 0, 1, 1],
}

/** The history read at `S` (pixels of the last image, a texel's centre at its index and a half), its texels expected at the depth
 *  `depth` (the surface's, or the mirror's plane's where the last eye saw it), over the texels `texel` gives; and the texels loaded. */
function readAt(S: Vec2, depth = DEPTH, texel: (at: number[]) => Texel = field) {
  const loads: number[][] = []
  const { temporalHistory } = shaderRun<{
    temporalHistory: (...args: unknown[]) => Read
  }>(wgslModule(REFLECTION_TEMPORAL_WGSL), ['temporalHistory'], {
    reflectionView: VIEW,
    historyIn: {},
    textureLoad: (_: object, at: number[]) => (loads.push([at[0], at[1]]), texel(at)),
    historyValid: (t: Texel) => t[1] > 0,
    texelRadiance: (t: Texel) => [t[0], t[0], t[0]],
    historyMoment: (t: Texel) => t[2],
    historyCount: (t: Texel) => t[3],
    historyDepth: (t: Texel) => t[4],
    reflectionDenoised: (c: number[]) => c,
  })
  // The clip position of the point at `DEPTH` whose device position is the pixel `S`: `w` its depth, its device depth 1 / `DEPTH`.
  const ndc = [(S[0] / SIZE[0]) * 2 - 1, 1 - (S[1] / SIZE[1]) * 2]
  const clip = [ndc[0] * DEPTH, ndc[1] * DEPTH, 1, DEPTH]
  const read = temporalHistory(clip, [0, 0, 0], depth, [0, 0, 1], [0, 0, 1], 0.5)
  return { read, loads }
}

test('a still view’s point, within 1/256 of a pixel of a texel’s centre, reads that texel alone, bit for bit: one load, not four', () => {
  const { read, loads } = readAt([20.5 + 1e-4, 10.5 - 1e-4])
  assert.deepEqual(loads, [[20, 10]], 'one texel')
  assert.deepEqual(read, {
    radiance: [21.1, 21.1, 21.1],
    moment: 0.5,
    count: 7,
    valid: true,
    still: true,
  })
  // A texel whose depth is not the one expected is refused, alone as among four.
  const far = readAt([20.5, 10.5], DEPTH, (at) => [...field(at).slice(0, 4), 2 * DEPTH] as Texel)
  assert.equal(far.read.valid, false)
  // A hundredth of a pixel off is no still view's point: its four texels.
  assert.equal(readAt([20.51, 10.5]).loads.length, 4)
})

test('a point a third of a pixel off a texel’s centre reads its four texels, weighed as they lie', () => {
  const { read, loads } = readAt([20.5 + 1 / 3, 10.5])
  assert.equal(loads.length, 4)
  // Along x a third of the way from texel 20 to 21: 21.1 + 1/3.
  assert.ok(Math.abs(read.radiance[0] - (21.1 + 1 / 3)) < 1e-9, `${read.radiance}`)
  assert.equal(read.still, false, 'a bilinear read softens')
})

/** The history field, an occluder's texels — half the mirror's depth — where `occluded` says. */
const occluder = (occluded: (at: number[]) => boolean) => (at: number[]): Texel =>
  occluded(at) ? ([...field(at).slice(0, 4), DEPTH / 2] as Texel) : field(at)

test('a hit’s history keeps the texels that hold its mirror: an occluder’s texels are refused at rest and read between texels', () => {
  const everywhere = occluder(() => true)
  // At rest (one texel), half a texel off and a third off (four): none kept, no history.
  for (const S of [
    [20.5, 10.5],
    [33, 10.5],
    [33.3, 10.8],
  ] as Vec2[])
    assert.equal(readAt(S, DEPTH, everywhere).read.valid, false, `${S}`)
  // Within the threshold (3 % jittered by the noise, half way: 3 %), the mirror's texels are kept.
  assert.equal(readAt([33, 10.5], DEPTH * 1.02).read.valid, true)
  // Read at (32.8, 10.3) of the texels' grid, one texel of the four an occluder's, (33, 10), the heaviest (0.8 · 0.7): the three others
  // kept, weighed as they lie and renormalised — (32, 10) 0.2 · 0.7, (32, 11) 0.2 · 0.3, (33, 11) 0.8 · 0.3, of radiance 33.1, 33.11
  // and 34.11.
  const edge = readAt([33.3, 10.8], DEPTH, occluder((at) => at[0] === 33 && at[1] === 10))
  assert.equal(edge.loads.length, 4)
  const kept = (0.14 * 33.1 + 0.06 * 33.11 + 0.24 * 34.11) / 0.44
  assert.ok(Math.abs(edge.read.radiance[0] - kept) < 1e-9, `${edge.read.radiance}`)
  // None expected (zero: the last eye's line runs along the plane): nothing kept.
  assert.equal(readAt([20.5, 10.5], 0).read.valid, false)
})

/** The view-projection of an eye at `eye` looking down −z, 60° vertically, an aspect of 2, its near plane at 0.1. */
function viewProjectionAt(eye: number[]) {
  const projection = perspectiveProjection(new Float64Array(16), 60, 2, 0.1, 1)
  const move = new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -eye[0]!, -eye[1]!, -eye[2]!, 1])
  return multiplyMatrix4(new Float64Array(16), projection, move)
}

test('the depth the last eye saw a mirror’s plane at where its hit’s image lies: the crossing of the line from that eye to the image', () => {
  // A tilted mirror through the origin, the pixel's point on it, the eye at (0, 3, 10), the hit 6 m on.
  const N = [0, 0.6, 0.8]
  const P = [0.5, 0.2, -0.15]
  const E = [0, 3, 10]
  const towards = E.map((e, k) => e - P[k]!)
  const V = towards.map((v) => v / Math.hypot(...towards))
  const image = P.map((p, k) => p - V[k]! * 6)
  const depthSeenFrom = (eye: number[]) =>
    shaderRun<{ temporalMirrorDepth: (P: number[], N: number[], image: number[]) => number }>(
      wgslModule(REFLECTION_TEMPORAL_WGSL),
      ['temporalMirrorDepth'],
      {
        reflectionView: {
          ...VIEW,
          radianceViewProj: new Mat([...viewProjectionAt(eye)]),
          radianceInverse: new Mat([...invertMatrix4(new Float64Array(16), viewProjectionAt(eye))]),
        },
      },
    ).temporalMirrorDepth(P, N, image)
  const dot = (a: number[], b: number[]) => a.reduce((sum, v, k) => sum + v * b[k]!, 0)
  // The eye still: the line from it to the image crosses the plane at the pixel's point, 10.15 m down the axis.
  assert.ok(Math.abs(depthSeenFrom(E) - 10.15) < 1e-9, `${depthSeenFrom(E)}`)
  // The eye moved to (1.5, 3.5, 10): where its line to the image crosses the plane, that point's depth down its axis.
  const last = [1.5, 3.5, 10]
  const ray = image.map((v, k) => v - last[k]!)
  const X = last.map((e, k) => e - ray[k]! * (dot(last, N) / dot(ray, N)))
  assert.ok(Math.abs(depthSeenFrom(last) - (last[2]! - X[2]!)) < 1e-9, `${depthSeenFrom(last)}`)
  assert.ok(Math.abs(last[2]! - X[2]! - 10.15) > 0.05, 'the crossing moved with the eye')
})
