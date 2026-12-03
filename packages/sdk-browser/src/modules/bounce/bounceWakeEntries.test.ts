// Whatever makes the bounce wanted after a session's first image while no rig is in place, the code
// loaded, the session wakes for the rig (`wakeForRig`, `WebgpuBounceState.waking`): its images are the
// module off's until the probes stand, never one bounced with nothing to bounce by — the host's word
// (`setWebgpuBounce`), a view that draws light after one that drew none, the module started again
// after its stop (`releaseBounce`). Each image is read as it is encoded, before its flush.
import test from 'node:test'
import assert from 'node:assert/strict'
import { draw, settleImages, turn } from '../../frame/slots/passSlot.fixture.ts'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { setWebgpuBounce } from '../../frame/prepare/bounce.ts'
import { bouncedWorld, held, type Session, untilRigged } from './bouncedWorld.fixture.ts'

/** Images of `session` rendered until it bounces with its probes standing, or fifty: the images
 *  whose word on the bounce read on while no probe stood, as each was encoded. */
async function untilBounced(session: Session) {
  const bare: number[] = []
  for (let image = 0; image < 50 && !(held(session).wanted && held(session).rigged); image++) {
    session.backend.render(cameraAt(0.1 + image * 0.02, 5))
    if (session.rt.bounce.wanted && !session.rt.bounce.probes) bare.push(image)
    await session.backend.flush()
    await turn()
  }
  return bare
}

/** A world's session of the bounce prepared with its code arrived: none waking for it. */
async function preparedWithCode(world: ReturnType<typeof bouncedWorld>) {
  const session = world.open()
  world.served.open()
  await world.served.demand.load()
  return session
}

test("the host's word on after the first image, the code loaded: off at once, until the probes stand", async (t) => {
  const world = bouncedWorld(t, { bounce: false })
  const session = await preparedWithCode(world)
  await session.backend.prepare()
  await draw(session.backend, 2)
  assert.equal(session.rt.bounce.waking, false, 'the code arrived: the session does not wake')
  setWebgpuBounce(session.rt, true)
  assert.equal(held(session).wanted, false, 'its word reads off at once: no probe stands')
  assert.deepEqual(await untilBounced(session), [], 'no image bounced before the probes stood')
  assert.equal(held(session).wanted, true, 'then bounced')
})

test('a view that draws light after one that drew none: off until the probes it rigs stand', async (t) => {
  const world = bouncedWorld(t)
  const session = await preparedWithCode(world)
  const { active } = session.rt.views
  const lit = active.overrides
  active.overrides = { ...lit, lighting: false }
  await session.backend.prepare()
  await draw(session.backend, 2)
  assert.equal(session.rt.bounce.probes ?? session.rt.bounce.pending, undefined, 'none rigged')
  active.overrides = lit
  assert.deepEqual(await untilBounced(session), [], 'no image bounced before the probes stood')
  assert.equal(held(session).wanted, true, 'then bounced')
})

test('the module started again after its stop, the code loaded: off until the probes stand again', async (t) => {
  const world = bouncedWorld(t)
  const session = await preparedWithCode(world)
  await session.backend.prepare()
  await untilRigged(session)
  await settleImages(session, 2)
  world.modules.page.set('bounce', false)
  await draw(session.backend, 2)
  world.modules.page.set('bounce', true)
  assert.deepEqual(await untilBounced(session), [], 'no image bounced before the probes stood')
  assert.equal(held(session).wanted, true, 'then bounced')
})

test('a raw view, the code loaded: nothing rigged; a view of the lit image then rigs, off until the probes stand', async (t) => {
  const world = bouncedWorld(t)
  const session = await preparedWithCode(world)
  // A row the view does not want asks nothing of its loaded code (`askSlotPrograms`), nor rigs (`ensureBounce`).
  session.backend.setDiagnostic('clusters')
  await session.backend.prepare()
  await draw(session.backend, 3)
  const { bounce } = session.rt
  assert.equal(bounce.probes ?? bounce.pending, undefined, 'a raw view rigs nothing')
  session.backend.setDiagnostic('beauty')
  assert.deepEqual(await untilBounced(session), [], 'no image bounced before the probes stood')
  assert.equal(held(session).wanted, true, 'then bounced')
})
