// The floor that sets off under the humanoid (row `movingFloor`, `ragdollReflexes.h` law 14) shown
// on frames whose lengths stray as a browser's do (`pacedFrame`): the floor's body moves at its
// node's speed at every step (`createKinematicMoves`, `../bodies/bodies.ts`), so it rides it on its
// feet until the floor has stopped, as on frames of one fixed step. On a person's feet (`shod`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { mulberry32 } from '../../../../math/src/sequence/random.ts'
import { PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { createStepClock } from '../step/stepClock.ts'
import { pacedFrame } from './ragdoll.fixture.ts'
import { n } from './ragdollBehaviourBody.fixture.ts'
import { shod } from './ragdollBehaviourShot.fixture.ts'
import { needOf, staged } from './ragdollBehaviourStand.fixture.ts'
import { heard } from './ragdollReflexes.fixture.ts'

/** The frames' mean lengths, s — a page drawn 60 and 120 times a second —, how far each strays
 *  from it either way at most, as a share of it — a browser's frames under load —, and the seed
 *  their lengths are drawn from: the same frames at every run. */
const MEANS = [1 / 60, 1 / 120]
const JITTER = 0.3
const SEED = 1527
/** How long it is watched once the floor has come to rest, s. */
const AFTER = 0.5

test('on uneven frames, on a floor setting off, it rides it on its feet to its stop', async () => {
  const row = ragdollBehaviour('movingFloor')
  const { accel, speed } = needOf(row, 'mover')
  // Gathering to its speed, holding it to `within`, then slowing as it gathered: at rest by then.
  const until = row.within + speed / accel + AFTER
  for (const mean of MEANS) {
    const { world, ragdoll } = await staged(row, shod)
    const told = heard(ragdoll)
    const [random, clock] = [mulberry32(SEED), createStepClock(PHYSICS_STEP)]
    ragdoll.show('movingFloor')
    let ran = 0
    while (ran < until) {
      const seconds = mean * (1 + JITTER * (2 * random() - 1))
      pacedFrame(world, clock, seconds)
      ran += seconds
    }
    const said = `frames of ${n(mean * 1000)} ms ± ${JITTER * 100} % (${told})`
    assert.ok(!told.includes('lostBalance'), `on its feet throughout: ${said}`)
    assert.ok(ragdoll.is('standing'), `standing once the floor stopped: ${said}`)
  }
})
