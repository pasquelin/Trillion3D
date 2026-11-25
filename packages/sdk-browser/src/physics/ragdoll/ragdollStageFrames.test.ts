// A row whose scene is laid under the body (`movingFloor`'s deck) staged by the engine
// (`ragdollStage.ts`) on a page's frames, its frame functions run after each frame's steps
// (`pageOrder`), on a body the page had set 'active': its staging gives it back to its animation
// for a frame, puts its model up onto its deck in a frame function, lays the deck once its bodies
// are there and lets it go 'active'. On regular frames of two fixed steps, on uneven ones about
// 8.3 ms (`unevenFrames`), and on slow ones of four, it stays on its deck: never thrown up at the
// speed its model was put up at (`ragdollDrive.cpp` keepAnimationSpeed), never let go inside it
// before a step carried it up there (`wait.place`, a frame at least). On a person's feet (`shod`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { createStepClock } from '../step/stepClock.ts'
import { pacedFrame, ragdollWorld } from './ragdoll.fixture.ts'
// After the ragdoll fixture: the modules both load are loaded in that fixture's order.
import { FRAME_MEANS, unevenFrames } from '../bodyPushes.fixture.ts'
import type { RagdollHandle } from './ragdoll.ts'
import { made } from './ragdollBehaviour.fixture.ts'
import { n } from './ragdollBehaviourBody.fixture.ts'
import { shod } from './ragdollBehaviourShot.fixture.ts'
import { solesHeight } from './ragdollBehaviourStand.fixture.ts'
import { heard } from './ragdollReflexes.fixture.ts'
import { stageBehaviour } from './ragdollStage.ts'
import { pageOrder, stageWorld } from './ragdollStageWorld.fixture.ts'

/** How far over or under where they were put on its deck its soles may stand once it is let go
 *  there, m: a centimetre — its stance settling, the solver's slop. */
const OFF = 0.01
/** Frames it stands 'active' before it is staged. */
const ACTIVE = 10

/**
 * The humanoid on feet, 'active' a while, then staged for `movingFloor` (`stageBehaviour`) on
 * frames of `next()` seconds each on a session's clock (`pacedFrame`), its staging's frame
 * functions run after each frame's steps (`pageOrder`): how far over and under where they were
 * put — its soles on its animation over the ground, raised by its deck's top — its soles stood
 * from the frame it went 'active' on to the end of its staging, and every event it told.
 */
async function stagedOnItsDeck(next: () => number) {
  const world = await ragdollWorld()
  const { ragdoll } = made(world, [0, 0, 0], { asset: shod })
  const ground = solesHeight(ragdoll)
  const told = heard(ragdoll)
  ragdoll.mode = 'active'
  world.run(ACTIVE)
  const row = ragdollBehaviour('movingFloor')
  const staging = stageBehaviour(ragdoll as RagdollHandle, row, stageWorld(world))
  const [afterSteps, clock] = [pageOrder(world), createStepClock(PHYSICS_STEP)]
  let [highest, lowest] = [-Infinity, Infinity]
  while (!staging.over) {
    const seconds = next()
    pacedFrame(world, clock, seconds)
    afterSteps(seconds)
    if (ragdoll.mode !== 'active') continue
    highest = Math.max(highest, solesHeight(ragdoll))
    lowest = Math.min(lowest, solesHeight(ragdoll))
  }
  assert.ok(!staging.error, String(staging.error))
  // Read 'active' at least once: its staging let it go on its deck.
  assert.ok(Number.isFinite(highest), "its staging let it go 'active' on its deck")
  const put = ground + staging.scenery.stand
  return { over: highest - put, under: put - lowest, told }
}

/** Asserts that the humanoid staged on its deck on `next`'s frames, `frames`, stayed on it. */
async function staysOnItsDeck(next: () => number, frames: string) {
  const { over, under, told } = await stagedOnItsDeck(next)
  const said = `${frames}: its soles ${n(over)} m over where they were put, ${n(under)} m under`
  assert.ok(over <= OFF, `never thrown up: ${said} (${told})`)
  assert.ok(under <= OFF, `never let go inside its deck: ${said} (${told})`)
  assert.ok(!told.includes('lostBalance'), `on its feet: ${said} (${told})`)
}

test('staged on its deck on frames of two steps, it is let go standing on it', () =>
  staysOnItsDeck(() => 2 * PHYSICS_STEP, 'frames of two steps'))

test('staged on its deck on uneven frames about 8.3 ms, it is let go standing on it', () =>
  staysOnItsDeck(unevenFrames(FRAME_MEANS[1]), 'uneven frames about 8.3 ms'))

test('staged on its deck on frames of four steps, a step carries it up before it is let go', () =>
  staysOnItsDeck(() => 4 * PHYSICS_STEP, 'frames of four steps'))
