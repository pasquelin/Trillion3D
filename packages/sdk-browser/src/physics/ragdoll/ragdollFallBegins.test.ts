// The step a standing ragdoll's balance goes, its fall begins: nothing holds it to the animation it
// left. Its animation carried aside while the balance keeps the body over its feet, a hard shove
// fells it straight along the shove, never drawn toward where the animation stands. Thrown up off
// its feet unasked, its balance goes once it has been off the ground as long as a drop it lands
// lasts (`fall.land`), however fast it went up (`ragdollBalance.cpp` stand).
import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { made, withPerson } from './ragdollBehaviour.fixture.ts'
import { standActive } from './ragdollBehaviourBodies.fixture.ts'
import { at, frames, reader, setMotion } from './ragdollBehaviourBody.fixture.ts'
import { FELLS, massCentre, shove, standing } from './ragdollReflexes.fixture.ts'

/** How far aside the animation is carried while the body stands (`+x`), metres, over how many
 *  frames. */
const ASIDE = 0.3
const CARRIED = 15
/** How far its centre may go toward the animation's side over its fall, metres. A hold toward the
 *  animation for the step the balance goes gives each part some 1 m/s that way (a 3 Hz hold over
 *  the 0.3 m gap), some 0.3 m over the fall; with none its fall goes straight, within a few cm. */
const TOWARD = 0.08

test('its balance lost, it falls from that step on: no pull toward the animation it stood away from', async () => {
  // A hit takes no hold away: what moves the body is the shove and its own drive.
  const { world, ragdoll, model, told } = await standing({ reflexes: { stagger: 0, getUp: 0 } })
  // The animation goes aside; the balance holds the body where its feet stand.
  world.run(CARRIED, (f) => void (model.position.x = (ASIDE * (f + 1)) / CARRIED))
  world.run(30)
  const before = massCentre(ragdoll)
  assert.ok(
    Math.abs(before.x) < ASIDE / 3,
    `it stands over its feet, not under the animation (centre x ${before.x.toFixed(3)} m)`,
  )
  shove(ragdoll, [0, 0, -1], FELLS)
  let toward = 0
  for (let f = 0; f < 60; f++) {
    world.run(1)
    toward = Math.max(toward, massCentre(ragdoll).x - before.x)
  }
  assert.ok(told.includes('lostBalance'), `its balance went (${told})`)
  assert.ok(
    toward < TOWARD,
    `its centre went ${toward.toFixed(3)} m toward the animation's side, at most ${TOWARD}`,
  )
})

/** How fast it is thrown straight up, m/s: some 0.2 m up, 0.41 s off the ground, where a drop of
 *  `fall.land` (0.5 legs, 0.45 m) lasts 0.30 s; by when its balance is gone, s — its flight's
 *  end not reached. A wait as long as its rise and that drop would see it land and stand. */
const THROWN = 2
const GONE_BY = 0.38

test('thrown up off its feet, not asked to hop, its balance goes once it has been off the ground as long as a drop it lands lasts, before it comes down', async () => {
  const world = await ragdollWorld()
  const { ragdoll, id } = made(world, [0, 0, 0], { asset: withPerson })
  standActive(world, [ragdoll])
  setMotion(world, ragdoll, [0, THROWN, 0], [0, 0, 0])
  const run = reader(world, id)
  run.run(frames(1))
  const lost = run.rose.get(S.lost)
  assert.ok(lost !== undefined && lost <= frames(GONE_BY), `its balance went at ${at(lost)}`)
})
