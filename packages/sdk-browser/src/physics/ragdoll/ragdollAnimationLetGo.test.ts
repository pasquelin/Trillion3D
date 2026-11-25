// A body its animation moved, let go by it, as the module sends its parts off (`ragdollDrive.cpp`
// freeParts, keepAnimationSpeed): each part keeps the speed its last kinematic step gave it only
// as far as its animation goes on moving it — its targets' next step —, none where they stand
// still. Its model put up a kerb in one frame and let go at the next, 'active' or limp, on frames
// of two fixed steps or of one, it is never thrown up at the speed that frame carried its bodies
// up at: 'active', it stands there. Its model walked at a steady speed and let go, it goes on at
// that speed. Lengths in metres.
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import { createStepClock } from '../step/stepClock.ts'
import { pacedFrame, ragdollWorld } from './ragdoll.fixture.ts'
import { block, centreOf, made, withPerson, type World } from './ragdollBehaviour.fixture.ts'
import { n } from './ragdollBehaviourBody.fixture.ts'
import { heard, massCentre, NO_REFLEXES } from './ragdollReflexes.fixture.ts'

/** The fixed steps of each frame it is played on: two — a page drawn 30 times a second —, then
 *  one; and the modes it is let go in. */
const PACES = [2, 1]
const LET_GO = ['active', 'limp'] as const
/** How high its model is put up in one frame, m: a kerb, far under how far it may be carried at
 *  once (`tuning.body.teleport`, a leg): its bodies are carried up over that frame's steps. */
const KERB = 0.1
/** Frames it stands on its animation first. */
const STANDS = 10
/** How long after it is let go its parts' rise is read, and how long it is watched, s. */
const JUST_AFTER = 0.1
const WATCHED = 0.5
/** The fastest a part let go standing may rise, m/s: what its holds and its stance give a body
 *  let go at rest, a tenth of the slowest throw this test could see — the kerb over two steps,
 *  3 m/s —; and how far its pelvis may rise over where it was put, m: a fifth of the kerb, above
 *  the small start a body going limp makes before it sinks (under 7 mm) and far below what a throw
 *  gives it (0.37 m at least). */
const RISE = 0.3
const ROSE = KERB / 5

/** `world`'s frames of `steps` fixed steps each on a session's clock, as a page drawn at that
 *  pace plays them (`pacedFrame`): `count` more of them, one by default. */
function pacedBy(world: World, steps: number) {
  const clock = createStepClock(PHYSICS_STEP)
  return (count = 1) => {
    for (let f = 0; f < count; f++) pacedFrame(world, clock, steps * PHYSICS_STEP)
  }
}

/**
 * The humanoid on its animation by a block a kerb high, its model put up onto it in one frame of
 * `steps` steps and let go in `mode` at the next: the fastest any part rose over a frame in the
 * `JUST_AFTER` after, how far its pelvis rose over where it was put in the `WATCHED` after — each
 * read as the frame after its step draws it —, what it told, and whether it stands then.
 */
async function putUpAKerb(steps: number, mode: (typeof LET_GO)[number]) {
  const world = await ragdollWorld()
  const { ragdoll, model } = made(world, [0, 0, 0], { asset: withPerson })
  block(world, [2, KERB, 2], [0, KERB / 2, 0])
  const told = heard(ragdoll)
  const play = pacedBy(world, steps),
    frame = steps * PHYSICS_STEP
  play(STANDS)
  model.position.y += KERB
  play()
  const put = centreOf(ragdoll, 0).y
  let was = ragdoll.parts.map(({ position }) => position.y),
    fastest = 0,
    highest = put
  ragdoll.mode = mode
  for (let f = 1; f <= Math.round(WATCHED / frame); f++) {
    play()
    const now = ragdoll.parts.map(({ position }) => position.y)
    const rises = now.map((y, k) => (y - was[k]) / frame)
    if (f <= Math.round(JUST_AFTER / frame)) fastest = Math.max(fastest, maxOf(rises))
    highest = Math.max(highest, centreOf(ragdoll, 0).y)
    was = now
  }
  return { fastest, rose: highest - put, told, stands: ragdoll.is('standing') }
}

test('put up a kerb in one frame and let go at the next, it is never thrown up', async () => {
  for (const steps of PACES)
    for (const mode of LET_GO) {
      const { fastest, rose, told, stands } = await putUpAKerb(steps, mode)
      const said =
        `frames of ${steps} step(s), let go ${mode}: its fastest part rose at ${n(fastest)} ` +
        `m/s, its pelvis ${n(rose, 4)} m over where it was put (${told})`
      assert.ok(fastest <= RISE, `no part thrown up: ${said}`)
      assert.ok(rose <= ROSE, `its pelvis no higher than it was put: ${said}`)
      if (mode === 'active')
        assert.ok(stands && !told.includes('lostBalance'), `on its feet: ${said}`)
    }
})

/** A walk's speed, m/s; how high its soles are held, m — let go, it falls clear of the ground over
 *  the frames read —; the frames it walks, then those it is read over once let go. */
const WALK = 1.5
const ALOFT = 2
const WALKS = 10
const READ = 6
/** How far from the walk's speed its centre of mass may go on, a share of it: its damping off, its
 *  holds none — its muscles alone, which give it no momentum of its own — and nothing it touches,
 *  only float sums change it. */
const KEPT = 0.01

/**
 * The humanoid held `ALOFT` on its animation, its model walked forward (-z) at `WALK` on frames of
 * `steps` steps, then let go in `mode` and its model walked on: its centre of mass's speed forward
 * over the `READ` frames after, m/s — the last read as the next frame draws it.
 */
async function walkedAndLetGo(steps: number, mode: (typeof LET_GO)[number]) {
  const world = await ragdollWorld()
  const { ragdoll, model } = made(world, [0, ALOFT, 0], { asset: withPerson })
  ragdoll.reflexes = NO_REFLEXES
  ragdoll.hold = 0
  ragdoll.damping = { linear: 0, angular: 0 }
  const play = pacedBy(world, steps),
    frame = steps * PHYSICS_STEP
  const walk = (frames: number) => {
    for (let f = 0; f < frames; f++) {
      model.position.z -= WALK * frame
      play()
    }
  }
  walk(WALKS)
  const from = massCentre(ragdoll).z
  ragdoll.mode = mode
  walk(READ)
  world.frame(0)
  return (from - massCentre(ragdoll).z) / (READ * frame)
}

test('walked at a steady speed and let go, it goes on at that speed', async () => {
  for (const steps of PACES)
    for (const mode of LET_GO) {
      const speed = await walkedAndLetGo(steps, mode)
      const said = `frames of ${steps} step(s), let go ${mode}: ${n(speed)} m/s, walked at ${WALK}`
      assert.ok(Math.abs(speed - WALK) <= KEPT * WALK, said)
    }
})
