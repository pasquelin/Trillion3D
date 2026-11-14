// What the accumulation knows of a near mirror's hit's motion since the last image (`temporalHitMotion`, run in JavaScript by
// `shaderRun`): still under a moving camera, followed where the screen shows it move — its motion mirrored across the mirror's plane, so
// its history is read where its image stood —, unknown off the screen, behind something, on a moving mirror and on the transparents'
// front surface, where the history keeps the short law, but on a still image, where nothing moved, where no see-through surface moves,
// and where the layer covering the pixel drew no motion of its own (#1598). Mutants of the last, each red here: the layers' motion not
// read (`frontStillAt` as `reflectionFrontStill`); read without the view's fourth bit; its sign or its second axis dropped; its
// bound made none; the unknown motion taken still.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { VECTOR_CODEC_WGSL } from '../../post/taa/velocityWgsl.ts'
import { REFLECTION_TEMPORAL_WGSL } from './temporalWgsl.ts'
import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { NO_LAYER_MOTION } from '../../blend/responsive.ts'

type Motion = { known: boolean; shift: number[]; moves: boolean }

const SIZE = [64, 32]
/** A view through the identity shifted by `x`, `y` and `z` in device position and depth. */
const shifted = (x: number, y = 0, z = 0) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]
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
  /** The words at the pane's pixel (still by default) and at the hit's (still), the depth seen at the hit's pixel (the hit's own;
   *  far beyond anything at every other pixel), the last view (the identity; its jitter none) and this one's jitter (none), the
   *  surface (the opaque one). */
  mirror?: number
  words?: number[]
  seen?: number
  last?: number[]
  jitter?: number[]
  layer?: number
  /** Whether the image is still (`ReflectionView.temporal.w`'s lowest bit, the velocity stage's `imageStill`), and whether nothing in it
   *  moves by itself (its second bit, `imageMovers`): neither by default. */
  still?: boolean
  noMovers?: boolean
  /** Whether no see-through surface moves by itself (its third bit, `layerMovers`): not by default. */
  layersStill?: boolean
  /** Whether the layers' motion the last image drew is their own at this image's pixels (its fourth bit, `layersOwnMotion`): not by
   *  default; the motion drawn at a pixel (none at any); the pixel the hit is read from (the pane's, (32, 16)). */
  layersOwn?: boolean
  drawn?: (x: number) => number[]
  at?: number[]
}
const motion = (hit: number, scene: Scene = {}) => {
  const [jx, jy, lx, ly] = scene.jitter ?? [0, 0, 0, 0]
  const last = (scene.last ?? shifted(0)).map((v, k) => v + (k === 12 ? lx : k === 13 ? ly : 0))
  // The hit's pixel on this image's screen, where the depth seen there is its own.
  const H = hitAt(hit)
  const S = [
    Math.floor(((H[0] + jx + 1) / 2) * SIZE[0]),
    Math.floor(((1 - H[1] - jy) / 2) * SIZE[1]),
  ]
  return shaderRun<{
    temporalHitMotion: (
      coord: number[],
      P: number[],
      V: number[],
      N: number[],
      hit: number,
    ) => Motion
  }>(wgslModule(REFLECTION_TEMPORAL_WGSL), ['temporalHitMotion'], {
    REFLECTION_LAYER: scene.layer ?? 0,
    reflectionView: {
      viewProj: new Mat(shifted(jx, jy)),
      radianceViewProj: new Mat(last),
      radianceInverse: new Mat([...invertMatrix4(new Float64Array(16), last)]),
      radiance: [...SIZE, 0, 0],
      jitter: [jx, jy, lx, ly],
      temporal: [
        0,
        0,
        0,
        (scene.still ? 1 : 0) |
          (scene.noMovers ? 2 : 0) |
          (scene.layersStill ? 4 : 0) |
          (scene.layersOwn ? 8 : 0),
      ],
      denoise: [12, 1, 0.03, 10],
      slab: [0.001, 0, 0, 0],
    },
    view: { viewport: [SIZE[0], SIZE[1], 1 / SIZE[0], 1 / SIZE[1]] },
    reflectionViewport: () => SIZE,
    temporalVectors: {
      size: SIZE,
      load: ([x, y]: number[]) =>
        x === 32 && y === 16 ? [scene.mirror ?? STILL, 0, 0, 0] : (scene.words ?? [STILL, 0, 0, 0]),
    },
    frontMotion: {
      size: SIZE,
      load: ([x]: number[]) => [...(scene.drawn?.(x) ?? [0, 0]), 0, 1],
    },
    surfaceDepthAt: (_: number, at: number[]) =>
      at[0] === S[0] && at[1] === S[1] ? (scene.seen ?? H[2]) : 99,
  }).temporalHitMotion(scene.at ?? [32, 16], P, V, N, hit)
}

const near = (a: number[], b: number[], what: string) =>
  a.forEach((v, k) => assert.ok(Math.abs(v - b[k]) < 1e-4, `${what}: ${a} against ${b}`))

test('a still hit is known under a moving camera, its image unshifted; so is a ray that met nothing', () => {
  for (const last of [shifted(0), shifted(0.1, 0, 0.25)]) {
    const still = motion(0.25, { last })
    assert.deepEqual([still.known, still.moves], [true, false])
    near(still.shift, [0, 0, 0], 'still')
  }
  // 655 m, the longest a texel holds: the environment, though its point lies off the screen.
  assert.equal(motion(655).known, true)
})

test('a hit the screen shows moving is followed: its image moved by its motion mirrored across the pane, whether the camera moved or not, along the screen or in depth, whatever the jitter of either image', () => {
  // The hit moved by Δ since the last image: its vector the device positions' difference, its depth step the depths', both drawn
  // without a jitter — the camera's motion (a tenth right, a quarter deeper) in each.
  const delta = [0.02, 0.01, 0.0625]
  const expected = along(image(hitAt(0.25)), image(along(hitAt(0.25), delta, -1)), -1)
  for (const [camera, jitter] of [
    [0, [0, 0, 0, 0]],
    [0.1, [0, 0, 0, 0]],
    [0.1, [0.01, -0.02, -0.03, 0.01]],
  ] as const) {
    const vector = codec.encodeOwnVector([delta[0] - camera, delta[1]], true)
    const followed = motion(0.25, {
      last: shifted(camera, 0, 2.5 * camera),
      jitter: [...jitter],
      words: [vector, codec.withDepthStep(0, delta[2] - 2.5 * camera), 0, 0],
    })
    assert.deepEqual([followed.known, followed.moves], [true, true])
    near(followed.shift, expected, `the camera moved ${camera}, the jitters ${jitter}`)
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

test('on a still image every hit is known still — off the screen, behind something, on the front surface —, its image unshifted', () => {
  // Three metres on, left of the screen; a quarter of a metre on, behind something nearer; the front surface.
  for (const [hit, scene] of [
    [3, {}],
    [0.25, { seen: 0.2 }],
    [0.25, { layer: 1 }],
  ] as const) {
    const still = motion(hit, { ...scene, still: true })
    assert.equal(still.known, true, `${hit} ${JSON.stringify(scene)}`)
    near(still.shift, [0, 0, 0], 'unshifted')
  }
})

test('on the front surface, where no see-through surface moves by itself though something else does, the hit is known as on the opaque one: still, followed, unknown off the screen (#1598)', () => {
  const front = { layer: 1, layersStill: true }
  const still = motion(0.25, front)
  assert.deepEqual([still.known, still.moves], [true, false], 'still')
  near(still.shift, [0, 0, 0], 'unshifted')
  const moving = { words: [codec.encodeOwnVector([0.02, 0.01], true), 0, 0, 0] }
  const followed = motion(0.25, { ...front, ...moving })
  assert.deepEqual([followed.known, followed.moves], [true, true], 'followed')
  assert.equal(motion(3, front).known, false, 'off the screen')
  // The opaque surface's vector at the pane's pixel tells nothing of the front one: a moving opaque surface behind the glass leaves its
  // hit known, which on the opaque surface it would not.
  const behind = { mirror: codec.encodeOwnVector([0.01, 0], true) }
  assert.equal(motion(0.25, { ...front, ...behind }).known, true, 'the front over a moving opaque')
  assert.equal(motion(0.25, { ...behind, layersStill: true }).known, false, 'the opaque surface')
})

test('on an image where nothing moves by itself every hit moved by the camera alone: known still, no vector read', () => {
  // The hit's pixel says it moves (a vector of its own): the image's word says nothing does, and wins — no vector is read.
  const moving = { words: [codec.encodeOwnVector([0.02, 0.01], true), 0, 0, 0] }
  assert.deepEqual(
    [motion(0.25, moving).known, motion(0.25, moving).moves],
    [true, true],
    'read where movers may move',
  )
  const alone = motion(0.25, { ...moving, noMovers: true })
  assert.deepEqual([alone.known, alone.moves], [true, false])
  near(alone.shift, [0, 0, 0], 'unshifted')
  assert.equal(motion(3, { noMovers: true }).known, true, 'off the screen too')
})

test('on the front surface, where the layers’ motion the last image drew is their own, a pane that drew none is known as on the opaque one, beside a car’s window that drives, which is not; a pane that moves, or drew an unknown motion, is not; the camera moving, as before (#1598)', () => {
  // The car's window, at the pixel right of the pane, drives left and a little down.
  const driving = (x: number) => (x === 33 ? [-2.5, 0.25] : [0, 0])
  const front = { layer: 1, layersOwn: true, drawn: driving }
  const pane = motion(0.25, front)
  assert.deepEqual([pane.known, pane.moves], [true, false], 'the still pane')
  near(pane.shift, [0, 0, 0], 'unshifted')
  assert.equal(motion(0.25, { ...front, at: [33, 16] }).known, false, 'the car’s window')
  const unknown = [NO_LAYER_MOTION, NO_LAYER_MOTION]
  const drew = (drawn: number[], layer = 1) => motion(0.25, { ...front, layer, drawn: () => drawn })
  for (const drawn of [[-0.02, 0], [0, 0.02], unknown])
    assert.equal(drew(drawn).known, false, `the pane drew ${drawn}`)
  // Within a 64th of a pixel on each axis, a pose that stood rounded: still.
  assert.equal(drew([0.01, -0.01]).known, true, 'within a 64th')
  // The opaque surface reads its own vector, whatever the layers drew.
  assert.equal(drew(unknown, 0).known, true, 'the opaque one')
  // The camera moved since the image that drew it (no fourth bit): the motion drawn holds the camera's, unknown; where no see-through
  // surface moves (the third bit), the pane known still under the moving camera, as before.
  const moved = { ...front, layersOwn: false, last: shifted(0.1, 0, 0.25) }
  assert.equal(motion(0.25, moved).known, false, 'the camera moved')
  const followed = motion(0.25, { ...moved, layersStill: true })
  assert.deepEqual([followed.known, followed.moves], [true, false], 'no see-through surface moves')
})
