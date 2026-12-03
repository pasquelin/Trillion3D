// The floor that sets off under the humanoid (row `movingFloor`, `ragdollReflexes.h` law 14) shown
// on frames whose lengths stray as a browser's do (`pacedFrame`), its scene moving the floor's node
// as each frame begins, or after the frame's steps as a page's frame functions do (`pageOrder`):
// the floor's body moves at its node's speed at every step (`createKinematicMoves`,
// `../bodies/kinematicMoves.ts`), so it rides it on its feet until the floor has stopped, as on
// frames of one fixed step. On a person's feet (`shod`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { createStepClock } from '../step/stepClock.ts'
import { pacedFrame } from './ragdoll.fixture.ts'
// After the ragdoll fixture: the modules both load are loaded in that fixture's order.
import { FRAME_JITTER, FRAME_MEANS, unevenFrames } from '../bodyPushes.fixture.ts'
import { n } from './ragdollBehaviourBody.fixture.ts'
import { shod } from './ragdollBehaviourShot.fixture.ts'
import { needOf, staged } from './ragdollBehaviourStand.fixture.ts'
import { heard } from './ragdollReflexes.fixture.ts'
import { pageOrder } from './ragdollStageWorld.fixture.ts'

/** How long it is watched once the floor has come to rest, s. */
const AFTER = 0.5

/** The row shown on frames about each of `FRAME_MEANS`, its scene's hooks run after each frame's
 *  steps when `late` (`pageOrder`): on its feet throughout, and standing once the floor stopped. */
async function ridesToItsStop(late: boolean) {
  const row = ragdollBehaviour('movingFloor')
  const { accel, speed } = needOf(row, 'mover')
  // Gathering to its speed, holding it to `within`, then slowing as it gathered: at rest by then.
  const until = row.within + speed / accel + AFTER
  for (const mean of FRAME_MEANS) {
    const { world, ragdoll } = await staged(row, shod)
    const told = heard(ragdoll)
    const [next, clock] = [unevenFrames(mean), createStepClock(PHYSICS_STEP)]
    const afterSteps = late ? pageOrder(world) : null
    ragdoll.show('movingFloor')
    let ran = 0
    while (ran < until) {
      const seconds = next()
      pacedFrame(world, clock, seconds)
      afterSteps?.(seconds)
      ran += seconds
    }
    const order = late ? "after each frame's steps" : 'as each frame begins'
    const said =
      `frames of ${n(mean * 1000)} ms ± ${FRAME_JITTER * 100} %, ` +
      `the floor moved ${order} (${told})`
    assert.ok(!told.includes('lostBalance'), `on its feet throughout: ${said}`)
    assert.ok(ragdoll.is('standing'), `standing once the floor stopped: ${said}`)
  }
}

test('on uneven frames, on a floor setting off, it rides it on its feet to its stop', () =>
  ridesToItsStop(false))

test('on uneven frames, its floor moved after each frame’s steps, it rides it to its stop', () =>
  ridesToItsStop(true))
