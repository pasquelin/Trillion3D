// What the accumulation knows of a near mirror's hit's motion since the last image (`temporalHitMotion`, run in JavaScript by
// `shaderRun`): still under a moving camera, followed where the screen shows it move — its motion mirrored across the mirror's plane, so
// its history is read where its image stood —, unknown off the screen, behind something, on a moving mirror and on the transparents'
// front surface, where the history keeps the short law.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { VECTOR_CODEC_WGSL } from '../../post/taa/velocityWgsl.ts'
import { REFLECTION_TEMPORAL_WGSL } from './temporalWgsl.ts'

type Motion = { known: boolean; shift: number[] }

const SIZE = [64, 32]
const IDENTITY = new Mat([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
/** The last view, the camera moved: everything a tenth of the screen's half width further right. */
const MOVED = new Mat([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0.1, 0, 0, 1])
const codec = shaderRun<{
  encodeOwnVector: (v: number[], own: boolean) => number
  withDepthStep: (word: number, step: number) => number
}>(VECTOR_CODEC_WGSL, ['encodeOwnVector', 'withDepthStep'], {})
const STILL = codec.encodeOwnVector([0, 0], false)

const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const along = (a: number[], b: number[], t: number) => a.map((x, k) => x + t * b[k])
const unit = (a: number[]) => a.map((x) => x / Math.sqrt(dot(a, a)))

// An orthographic view through the identity: a world point (x, y, z) at the device position (x, y), at the depth z. A pane at P,
// at the pixel (32, 16), seen from the eye along −z, tilted toward it; its mirror direction meets the scene `hit` metres on.
const P = [0, 0, 0.5]
const V = [0, 0, -1]
const N = unit([-0.6, 0, -0.8])
const mirrored = along([0, 0, 1], N, -2 * dot([0, 0, 1], N))
const hitAt = (hit: number) => along(P, mirrored, hit)
/** A point's image across the pane's plane. */
const image = (X: number[]) => along(X, N, -2 * dot(along(X, P, -1), N))

interface Scene {
  /** The words at the pane's pixel (still by default) and at the hit's (still), the depth seen at the hit's pixel (the hit's own),
   *  the last view (the identity), the surface (the opaque one). */
  mirror?: number
  words?: number[]
  seen?: number
  last?: Mat
  layer?: number
}
const motion = (hit: number, scene: Scene = {}) =>
  shaderRun<{
    temporalHitMotion: (coord: number[], P: number[], V: number[], N: number[], hit: number) => Motion
  }>(wgslModule(REFLECTION_TEMPORAL_WGSL), ['temporalHitMotion'], {
    REFLECTION_LAYER: scene.layer ?? 0,
    reflectionView: {
      viewProj: IDENTITY,
      radianceViewProj: scene.last ?? IDENTITY,
      jitter: [0, 0, 0, 0],
      denoise: [12, 1, 0.03, 10],
      slab: [0.001, 0, 0, 0],
    },
    view: { viewport: [SIZE[0], SIZE[1], 1 / SIZE[0], 1 / SIZE[1]], inverseViewProjection: IDENTITY },
    reflectionViewport: () => SIZE,
    temporalVectors: {
      size: SIZE,
      load: ([x, y]: number[]) =>
        x === 32 && y === 16 ? [scene.mirror ?? STILL, 0, 0, 0] : (scene.words ?? [STILL, 0, 0, 0]),
    },
    surfaceDepthAt: () => scene.seen ?? hitAt(hit)[2],
  }).temporalHitMotion([32, 16], P, V, N, hit)

const near = (a: number[], b: number[], what: string) =>
  a.forEach((v, k) => assert.ok(Math.abs(v - b[k]) < 1e-4, `${what}: ${a} against ${b}`))

test('a still hit is known under a moving camera, its image unshifted; so is a ray that met nothing', () => {
  for (const last of [IDENTITY, MOVED]) {
    const still = motion(0.25, { last })
    assert.equal(still.known, true)
    near(still.shift, [0, 0, 0], 'still')
  }
  // 655 m, the longest a texel holds: the environment, though its point lies off the screen.
  assert.equal(motion(655).known, true)
})

test('a hit the screen shows moving is followed: its image moved by its motion mirrored across the pane, whether the camera moved or not', () => {
  // The hit moved by Δ since the last image: its vector the device positions' difference, its depth step the depths'.
  const delta = [0.02, 0.01, 0.05]
  const expected = along(image(hitAt(0.25)), image(along(hitAt(0.25), delta, -1)), -1)
  for (const [last, camera] of [
    [IDENTITY, 0],
    [MOVED, 0.1],
  ] as const) {
    const vector = codec.encodeOwnVector([delta[0] - camera, delta[1]], true)
    const followed = motion(0.25, { last, words: [vector, codec.withDepthStep(0, delta[2]), 0, 0] })
    assert.equal(followed.known, true)
    near(followed.shift, expected, `the camera moved ${camera}`)
  }
})

test('a hit off the screen, behind something, on a moving mirror or on the front surface is not known', () => {
  // Three metres on, the hit lies left of the screen.
  assert.equal(motion(3).known, false, 'off the screen')
  assert.equal(motion(0.25, { seen: 0.2 }).known, false, 'behind something nearer')
  assert.equal(
    motion(0.25, { mirror: codec.encodeOwnVector([0.01, 0], true) }).known,
    false,
    'a moving mirror',
  )
  assert.equal(motion(0.25, { layer: 1 }).known, false, 'the front surface, which has no vector')
})
