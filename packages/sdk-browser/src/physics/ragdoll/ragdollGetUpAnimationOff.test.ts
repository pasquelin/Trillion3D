// A ragdoll's get-up in a world whose animation module is off: its world advances no mixer, so a
// get-up clip would never end — the ragdoll held for ever in its first frame. It rises as one with
// no clip does, and a clip the module stops while it plays is let go of once its blend is done:
// up, active again, told so. A ragdoll no world's animation holds (the page's own scene, as here
// by default) rises by its clip as ever (`ragdollGetUp.test.ts`).
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import { RAGDOLL_STATUS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { createWorldAnimation } from '../../modules/animation/engine.ts'
import { ragdollPage } from './ragdoll.fixture.ts'
import { getUpClipsOf, heard } from './ragdollReflexes.fixture.ts'
import { madeIn } from './ragdollWords.fixture.ts'
import type { RagdollHandle } from './ragdoll.ts'

/** An active ragdoll made on the page, its get-up at 1 by clips of 0.1 s, at rest 2 m along z from
 *  its animation — it rises at the next frame —, its scene a world's whose animation is made off
 *  (`animation`, run to switch it on). */
function lyingInWorld(t: TestContext) {
  const page = ragdollPage()
  const animation = createWorldAnimation(() => {}, page.scene)
  t.after(() => animation.dispose())
  const { ragdoll } = page.place()
  const told = heard(ragdoll)
  ragdoll.reflexes = { getUp: 1 }
  ragdoll.getUpClips = getUpClipsOf(0.1)
  ragdoll.mode = 'active'
  const { id } = madeIn(page)
  page.tick(id, ragdoll, RAGDOLL_STATUS.fallen | RAGDOLL_STATUS.rested, [0, 0, 2])
  return { page, ragdoll, told, animation }
}

test('its world’s animation off, it rises with no clip: by its own muscles, no clip blended into', (t) => {
  const { page, ragdoll } = lyingInWorld(t)
  page.frame()
  const { action, unaided, rising } = (ragdoll as RagdollHandle)._getUp
  assert.deepEqual([rising, unaided, action], [true, true, null], 'rising by its own muscles')
  assert.equal(ragdoll.mode, 'active', 'not blended into a clip')
})

test('its world’s animation switched off while its clip plays: the clip let go of, it gets up', (t) => {
  const { page, ragdoll, told, animation } = lyingInWorld(t)
  animation.run(true)
  page.frame()
  const action = (ragdoll as RagdollHandle)._getUp.action
  assert.ok(action?.playingNow, 'it rose by its clip')
  assert.equal(ragdoll.mode, 'animated')
  animation.stop()
  // Its world's step advances no mixer now: the clip stands where it was.
  for (let f = 0; f < 60; f++) page.frame(PHYSICS_STEP)
  assert.deepEqual([ragdoll.mode, told.at(-1)], ['active', 'gotUp'], 'up once its blend is done')
  assert.equal(action.playingNow, false, 'its clip let go of')
})
