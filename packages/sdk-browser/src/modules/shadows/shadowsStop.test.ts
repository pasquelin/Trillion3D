// The shadows module's stop (`releaseShadows`, `PassSlotCode.release`): a module off holds nothing,
// so every buffer and texture the shadows' code made on the session is given back — the maps' pool,
// tables, masks, readbacks and denoise, the casters' words, changes and feed, the contact shadows'
// march, which only their code makes and only the lit passes of a shadowed image read — whatever
// `shadowDynamicDeallocationMode` keeps, the maps' programs forgotten; the start makes them again and
// the session shadows once more.
import test from 'node:test'
import assert from 'node:assert/strict'
import { draw, settleImages } from '../../frame/slots/passSlot.fixture.ts'
import { shadowsLanded } from '../../lighting/shadows/vsm/frame/vsmGates.ts'
import { bendTargetFor } from '../../lighting/contactShadow/bendTarget.ts'
import { shadowedWorld, shadowsHeld } from './shadowedWorld.fixture.ts'

/** No buffer nor texture of the shadows alive. */
const NOTHING = { maps: 0, casters: 0, contact: 0, capsule: 0 }

test('the stop gives back every buffer and texture the shadows made; the start makes the maps again', async (t) => {
  const world = shadowedWorld(t)
  const session = world.open()
  const { rt } = session
  world.served.open()
  await session.backend.prepare()
  await settleImages(session, 3)
  // The contact shadows' march of the last image, as a light's march leaves it (`encodeBendContactShadows`).
  bendTargetFor(rt, rt.gpu.device!, 8, 8, 1)
  const drawing = shadowsHeld(session)
  assert.ok(drawing.maps > 0, "the maps' pool and tables made")
  assert.ok(drawing.contact > 0, "the contact shadows' march and its ranks")
  assert.ok(rt.lights.vsm && shadowsLanded(rt.lights))
  world.modules.page.set('shadows', false)
  assert.deepEqual(world.released, [true], 'the stop found the shadows held')
  assert.deepEqual(shadowsHeld(session), NOTHING)
  assert.equal(rt.lights.vsm, undefined)
  assert.equal(shadowsLanded(rt.lights), false, "the maps' programs forgotten")
  await draw(session.backend, 2)
  assert.deepEqual(shadowsHeld(session), NOTHING, 'the images of the module off make none')
  world.modules.page.set('shadows', true)
  await settleImages(session, 4)
  assert.ok(shadowsHeld(session).maps > 0, 'made again')
  assert.ok(rt.lights.vsm && shadowsLanded(rt.lights), 'the session shadows again')
})
