// A trained swimmer's legs in the world's water (`ragdollActs.h` law 16), the `buoyancy` row's
// water staged for it, measured on the test humanoid: swimming ahead, its legs trail behind its
// hips along its way — laid along its stroke as far as its hips swing them —, never drawn up ahead
// of it as a body sitting in the water. Lengths in metres, a frame one fixed step; its front -z.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mean } from '../../../../math/src/scalar/quantile.ts'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { centreOf, dot } from './ragdollBehaviour.fixture.ts'
import { frames, jointOf, n, rankOf } from './ragdollBehaviourBody.fixture.ts'
import { staged } from './ragdollBehaviourStand.fixture.ts'

/** Its front, the way it is asked to swim. */
const AHEAD = { x: 0, y: 0, z: -1 }
/** How long it swims before it is read, and how long it is read, s. */
const SETTLED = 3
const READ = 6
/** The most its thighs may point ahead along its way from its hips, on the mean: a cosine. Laid
 *  along its stroke, they trail behind it, or ahead of it no farther than its hips stop them as
 *  they swing back; sitting in the water, its thighs held out ahead of it, some 0.8. */
const TRAIL = 0.5

test('swimming ahead trained, its legs trail behind its hips along its way: laid along its stroke as far as its hips swing them, never drawn up ahead of it as a body sitting in the water', async (t) => {
  const { world, ragdoll } = await staged(ragdollBehaviour('buoyancy'))
  ragdoll.tuning = { swim: { skill: 1 } }
  ragdoll.act('swim', { toward: AHEAD })
  const thighs = [rankOf(ragdoll, 'thigh', -1), rankOf(ragdoll, 'thigh', 1)]
  world.run(frames(SETTLED))
  const ahead: number[] = []
  world.run(frames(READ), () =>
    thighs.forEach((k) =>
      ahead.push(dot(centreOf(ragdoll, k).sub(jointOf(ragdoll, k)).normalize(), AHEAD)),
    ),
  )
  const along = mean(ahead)
  t.diagnostic(`its thighs along its way: ${n(along)}`)
  assert.ok(along < TRAIL, `its thighs trail behind its hips: ${n(along)} along its way`)
})
