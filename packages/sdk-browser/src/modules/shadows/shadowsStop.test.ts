// The shadows module's stop (`releaseShadows`, `PassSlotCode.release`): a module off holds nothing,
// so every buffer and texture the shadows' code made on the session is given back — the maps' pool,
// tables, masks, readbacks and denoise, the casters' words, changes and feed, the contact shadows'
// march and the body shadows' view, layers and indirect factors — an object casting them —, which
// only their code makes and only a shadowed image reads — whatever `shadowDynamicDeallocationMode`
// keeps, the maps' programs forgotten; the start makes them again and the session shadows once more.
import test from 'node:test'
import assert from 'node:assert/strict'
import { draw, settleImages } from '../../frame/slots/passSlot.fixture.ts'
import { shadowsLanded } from '../../lighting/shadows/pagedShadow/frame/pagedShadowGates.ts'
import { bendTargetFor } from '../../lighting/contactShadow/bendTarget.ts'
import { capsuleLocalLayers } from './bodyShadows/host.ts'
import { castCapsules, shadowedWorld, shadowsHeld } from './shadowedWorld.fixture.ts'

/** No buffer nor texture of the shadows alive. */
const NOTHING = { maps: 0, denoise: 0, casters: 0, contact: 0, capsule: 0, factors: 0 }

/** The sun's mask denoised, as by default: the stop gives back the denoise's state too. */
const DENOISED = { shadowDenoise: true, shadowDenoiseIterationsDirectional: 1 }

test('the stop gives back every buffer and texture the shadows made; the start makes the maps again', async (t) => {
  const world = shadowedWorld(t, DENOISED)
  const session = world.open()
  const { rt } = session
  world.served.open()
  await session.backend.prepare()
  await settleImages(session, 3)
  // The contact shadows' march of the last image, as a light's march leaves it (`encodeBendContactShadows`).
  const device = rt.gpu.device!
  bendTargetFor(rt, device, 8, 8, 1)
  // The body shadows' layers of a sun and a local light, as a first-person shadow forces them.
  const lights = [{ type: 'directional' }, { type: 'point' }] as never
  capsuleLocalLayers(rt, undefined as never, device.createCommandEncoder(), lights, 1, true)
  const drawing = shadowsHeld(session)
  assert.ok(drawing.maps > 0, "the maps' pool and tables made")
  assert.ok(drawing.denoise > 0, "the sun's mask denoised")
  assert.ok(drawing.casters > 0, "the casters' words, changes and feed")
  assert.ok(drawing.contact > 0, "the contact shadows' march and its ranks")
  assert.ok(drawing.capsule > 0, "the body shadows' layers")
  assert.ok(rt.lights.pagedShadow && shadowsLanded(rt.lights))
  // A pool the device refused once (`pagedShadowGrant.ts`): the next start asks it again.
  rt.lights.pagedShadowRefusal = { wanted: 1 } as never
  world.modules.page.set('shadows', false)
  assert.equal(rt.lights.pagedShadowRefusal, undefined, 'the refusal forgotten')
  assert.deepEqual(world.released, [true], 'the stop found the shadows held')
  assert.deepEqual(shadowsHeld(session), NOTHING)
  assert.equal(rt.lights.pagedShadow, undefined)
  assert.equal(shadowsLanded(rt.lights), false, "the maps' programs forgotten")
  await draw(session.backend, 2)
  assert.deepEqual(shadowsHeld(session), NOTHING, 'the images of the module off make none')
  world.modules.page.set('shadows', true)
  await settleImages(session, 4)
  assert.ok(shadowsHeld(session).maps > 0, 'made again')
  assert.ok(rt.lights.pagedShadow && shadowsLanded(rt.lights), 'the session shadows again')
})

test('a stop gives back the body shadows an object cast: their view and the indirect factors the lighting read', async (t) => {
  const world = shadowedWorld(t)
  const session = world.open()
  world.served.open()
  await session.backend.prepare()
  await settleImages(session, 1)
  castCapsules(session)
  await settleImages(session, 4)
  const drawing = shadowsHeld(session)
  assert.ok(drawing.capsule > 0, "the body shadows' view")
  assert.ok(drawing.factors > 0, 'the indirect factors')
  world.modules.page.set('shadows', false)
  assert.deepEqual(shadowsHeld(session), NOTHING)
  await draw(session.backend, 2)
  assert.deepEqual(shadowsHeld(session), NOTHING, 'the images of the module off draw none')
})
