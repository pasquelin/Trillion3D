// The blades' own motion (`bladeWgsl.ts`): the tilts at the image before against the tilts now, and the
// vector a blade writes in the velocity stage's code, run on the processor.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslModule } from '../../../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../../../materials/texture/shaderRunMatrix.fixture.ts'
import {
  BLADE_DRAW_PARTS_WGSL,
  bladeTiltBeforeWgsl,
  bladeTiltThenWgsl,
  bladeTiltWgsl,
  bladeVectorWgsl,
} from './bladeWgsl.ts'
import { bladeJitter, bladeTilt, bladeVector, type BladeDrawValues } from './blade.ts'
import { DRAW, close } from './bladeWgsl.fixture.ts'

/** The tilts at the image before and a pixel's vector, run on the processor: the wind at a point by
 *  `wind` (its state, then the point), the push as the field held it by `pushThen`. */
function motionRunner(
  draw: BladeDrawValues,
  wind: { now: unknown; prev: unknown },
  windAt: (p: number[], state: unknown) => number[],
  pushPrevAt: (p: number[]) => number[],
) {
  return shaderRun<{
    bladeTiltBefore(facing: number[], world: number[], u: number): number[]
    bladeVector(now: number[], before: number[]): number
    decodeVector(word: number): number[]
    encodeOwnVector(v: number[], own: boolean): number
    hasOwnMotion(word: number): boolean
  }>(
    wgslModule(...BLADE_DRAW_PARTS_WGSL, bladeTiltWgsl, bladeTiltBeforeWgsl, bladeVectorWgsl),
    ['bladeTiltBefore', 'bladeVector', 'decodeVector', 'encodeOwnVector', 'hasOwnMotion'],
    {
      draw: { ...draw, worldToClip: new Mat(draw.worldToClip) },
      wind,
      windAt,
      pushPrevAt,
      // The push's bend is the twin's input here: the field's value as given.
      pushBend: (push: number[]) => push,
    },
  )
}

// A blade's own motion is its tilts now against its tilts at the image before, by the wind as it
// blew then and the push as the field held it then; where both stand, the tilts are the same to the
// bit and the blade writes no vector: the velocity stage's own stands, the camera's alone at the
// blade's depth, the ground's motion to the bit. A paused world advances its wind by nothing, its
// state before the same as now: the camera alone moves its blades.
test('a blade moves by itself by the wind and the push of the image before, and stands to the bit where they stand', () => {
  const still = { speed: 0 },
    blowing = { speed: 5 },
    gust = { speed: 7 }
  const windAt = (p: number[], state: unknown) => {
    const speed = (state as { speed: number }).speed
    return [speed * Math.cos(p[0]!), speed * Math.sin(p[1]!)]
  }
  for (let n = 0; n < 30; n++) {
    const root = [n * 1.37 - 20, 31.25 - n * 0.71]
    const u = bladeJitter(root)
    const yaw = n * 0.41
    const facing = [-Math.sin(yaw), Math.cos(yaw)]
    const push = n % 3 === 0 ? [0.3, -0.2] : [0, 0]
    // Still air, no push moving: the tilts before are the tilts now, to the bit.
    const standing = motionRunner(DRAW, { now: still, prev: still }, windAt, () => push)
    const now = bladeTilt(DRAW, facing, windAt(root, still), push, u)
    assert.deepEqual(
      standing.bladeTiltBefore(facing, root, u).map(Math.fround),
      now.map(Math.fround),
      'still air',
    )
    // Paused while it blows: the state before is the state now.
    const paused = motionRunner(DRAW, { now: blowing, prev: blowing }, windAt, () => push)
    assert.deepEqual(
      paused.bladeTiltBefore(facing, root, u).map(Math.fround),
      bladeTilt(DRAW, facing, windAt(root, blowing), push, u).map(Math.fround),
      'paused',
    )
    // A gust since the image before, and a push relaxing: the tilts the twin gives with them.
    const pushBefore = [push[0]! + 0.1, push[1]!]
    const moving = motionRunner(DRAW, { now: gust, prev: blowing }, windAt, () => pushBefore)
    const before = bladeTilt(DRAW, facing, windAt(root, blowing), pushBefore, u)
    close(moving.bladeTiltBefore(facing, root, u), before, 1e-6, 'tilts before')
    const tiltNow = bladeTilt(DRAW, facing, windAt(root, gust), push, u)
    assert.ok(
      tiltNow.some((t, k) => t !== before[k]),
      'the gust moved it',
    )
  }
})

// A blade's vector is its point's device place now less where it stood at the image before, the
// velocity stage's own code (`encodeOwnVector`), flagged as a surface's own motion — never 0, the
// word of a pixel no blade moved on —; a point behind the camera then is put off the screen.
test("a blade's vector is its own motion on the screen, in the velocity stage's code, never the word of none", () => {
  const run = motionRunner(
    DRAW,
    { now: {}, prev: {} },
    () => [0, 0],
    () => [0, 0],
  )
  const cases: [number[], number[]][] = [
    [
      [0.2, -0.1, 0.5, 2],
      [0.21, -0.12, 0.5, 2.01],
    ],
    [
      [-1.5, 0.75, 0.1, 3],
      [-1.2, 0.5, 0.1, 2.5],
    ],
    [
      [0.3, 0.3, 0.2, 1],
      [0.3, 0.3, 0.2, 1],
    ],
    [
      [0.1, 0.2, 0.3, 1],
      [0.1, 0.2, 0.3, -1],
    ],
  ]
  for (const [now, before] of cases) {
    const word = run.bladeVector(now, before)
    assert.notEqual(word, 0, 'never the word of none')
    assert.equal(run.hasOwnMotion(word), true, 'its own motion')
    const twin = bladeVector(now, before)
    if (before[3]! <= 0) assert.equal(word, run.encodeOwnVector(twin, true), 'off the screen')
    // The code keeps a vector to its 16-bit square root's step.
    else close(run.decodeVector(word), twin, 2e-4, 'vector')
  }
})

// Where the view's wind and its push field stand as they stood (`draw.swaying` 0: the wind's two
// states the same words or both still, the field not drawn again), the tilts before are the tilts
// now to the bit — the test above —: the vertex reads neither, and its blade moves by itself no more
// than it did.
test('a view whose wind and push field stand reads no tilt before: its tilts now, the same words', () => {
  const blowing = { speed: 5 },
    gust = { speed: 7 }
  let reads = 0
  const windAt = (p: number[], state: unknown) => {
    reads++
    const speed = (state as { speed: number }).speed
    return [speed * Math.cos(p[0]!), speed * Math.sin(p[1]!)]
  }
  const pushPrevAt = () => (reads++, [0.1, -0.2])
  const run = (moving: number) =>
    shaderRun<{
      bladeTiltThen(facing: number[], world: number[], u: number, tilt: number[]): number[]
      bladeTiltBefore(facing: number[], world: number[], u: number): number[]
    }>(
      wgslModule(...BLADE_DRAW_PARTS_WGSL, bladeTiltWgsl, bladeTiltBeforeWgsl, bladeTiltThenWgsl),
      ['bladeTiltThen', 'bladeTiltBefore'],
      {
        draw: { ...DRAW, swaying: moving, worldToClip: new Mat(DRAW.worldToClip) },
        wind: { now: gust, prev: blowing },
        windAt,
        pushPrevAt,
        pushBend: (push: number[]) => push,
      },
    )
  const standing = run(0),
    moving = run(1)
  for (let n = 0; n < 12; n++) {
    const root = [n * 1.37 - 20, 31.25 - n * 0.71]
    const u = bladeJitter(root)
    const facing = [-Math.sin(n * 0.41), Math.cos(n * 0.41)]
    const tilt = bladeTilt(DRAW, facing, windAt(root, blowing), [0, 0], u)
    reads = 0
    assert.equal(standing.bladeTiltThen(facing, root, u, tilt), tilt, 'its tilts now, as given')
    assert.equal(reads, 0, 'no wind nor push before read')
    assert.deepEqual(
      moving.bladeTiltThen(facing, root, u, tilt),
      moving.bladeTiltBefore(facing, root, u),
      'moving: the tilts before',
    )
    assert.ok(reads > 0)
  }
})
