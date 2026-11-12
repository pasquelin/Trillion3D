// The step a standing ragdoll's balance goes, its fall begins: nothing holds it to the animation it
// left. Its animation carried aside while the balance keeps the body over its feet, a hard shove
// fells it straight along the shove, never drawn toward where the animation stands.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { centreOf, heard, shove } from './ragdollReflexes.fixture.ts'

/** How far aside the animation is carried while the body stands (`+x`), metres, over how many
 *  frames. */
const ASIDE = 0.3
const CARRIED = 15
/** The shove that fells it at once, N·s (`ragdollBalance.test.ts`). */
const HARD = 180
/** How far its centre may go toward the animation's side over its fall, metres. A hold toward the
 *  animation for the step the balance goes gives each part some 1 m/s that way (a 3 Hz hold over
 *  the 0.3 m gap), some 0.3 m over the fall; with none its fall goes straight, within a few cm. */
const TOWARD = 0.08

test('its balance lost, it falls from that step on: no pull toward the animation it stood away from', async () => {
  const world = await ragdollWorld()
  const { ragdoll, model } = world.place()
  // A hit takes no hold away: what moves the body is the shove and its own drive.
  ragdoll.reflexes = { stagger: 0, getUp: 0 }
  const told = heard(ragdoll)
  world.run(2)
  ragdoll.mode = 'active'
  world.run(30)
  // The animation goes aside; the balance holds the body where its feet stand.
  world.run(CARRIED, (f) => void (model.position.x = (ASIDE * (f + 1)) / CARRIED))
  world.run(30)
  const before = centreOf(ragdoll)
  assert.ok(
    Math.abs(before.x) < ASIDE / 3,
    `it stands over its feet, not under the animation (centre x ${before.x.toFixed(3)} m)`,
  )
  shove(ragdoll, [0, 0, -1], HARD)
  let toward = 0
  for (let f = 0; f < 60; f++) {
    world.run(1)
    toward = Math.max(toward, centreOf(ragdoll).x - before.x)
  }
  assert.ok(told.includes('lostBalance'), `its balance went (${told})`)
  assert.ok(
    toward < TOWARD,
    `its centre went ${toward.toFixed(3)} m toward the animation's side, at most ${TOWARD}`,
  )
})
