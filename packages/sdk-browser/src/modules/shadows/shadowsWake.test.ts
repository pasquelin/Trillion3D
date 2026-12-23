// A session that wants the shadows after its first image — opened while their module was off, then
// started — asks the maps' programs off the frame (`askShadowPrograms`): each image meanwhile is the
// image of `shadowQuality: 0`, drawn at once, no frame held on them; once they land the shadows swap
// in, the view told once (`programLanded`), however many images asked while they compiled.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { draw, turn } from '../../frame/slots/passSlot.fixture.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { swapsLanded, swapsSettled } from '../../lighting/deferred/compileLedger.ts'
import {
  landShadows,
  shadowsLanded,
  shadowsOn,
} from '../../lighting/shadows/pagedShadow/frame/pagedShadowGates.ts'
import {
  compilesHeld,
  heard,
  shadowed,
  shadowedWorld,
  type Session,
} from './shadowedWorld.fixture.ts'
import { PROGRAMS_LATE_MS } from './life.ts'
import { turns, stepUntil } from '../../../../../tests/kit/turns.ts'

/** Whether the shadows' code's ask of the maps' programs of `session` is under way. */
const asksPrograms = (session: Session) => session.waitedFor().includes('shadows maps programs')

/** A session of `world` opened while its shadows module is off and prepared, the module turned on
 *  and its code arrived before the first image, the compiles held (`compilesHeld`), that image
 *  asked until it asks the maps' programs: the session, and the call that lands the compiles. */
async function firstImageAsking(world: ReturnType<typeof shadowedWorld>) {
  world.modules.page.set('shadows', false)
  const session = world.open()
  const { hold, land } = compilesHeld(session)
  world.served.open()
  await session.backend.prepare()
  world.modules.page.set('shadows', true)
  await world.served.demand.load()
  hold()
  session.backend.render(cameraAt(0.1, 5))
  await stepUntil(() => asksPrograms(session), 200, turn)
  return { session, land }
}

/** A session of `world` opened while its shadows module is off, its first images drawn, the compiles
 *  asked from then on held (`compilesHeld`): the session, and the calls that end those compiles. */
async function firstImageDrawnOff(world: ReturnType<typeof shadowedWorld>) {
  world.modules.page.set('shadows', false)
  const session = world.open()
  const { hold, land, refuse } = compilesHeld(session)
  world.served.open()
  await session.backend.prepare()
  await draw(session.backend, 2)
  hold()
  return { session, land, refuse }
}

test("started after the first image: drawn as off, never held, while the maps' programs compile; swapped in once, told once", async (t) => {
  const world = shadowedWorld(t)
  const { session, land } = await firstImageDrawnOff(world)
  assert.equal(world.served.asked(), 0, 'no code fetched while the module is off')
  world.modules.page.set('shadows', true)
  session.backend.render(cameraAt(0.1, 5))
  await stepUntil(() => world.served.demand.arrived, 2000, turn)
  assert.equal(world.served.demand.arrived, true, 'the code fetched once the module started')
  const causes = heard(session)
  for (let image = 0; image < 3; image++) {
    const drawn = session.drawnImages()
    session.backend.render(cameraAt(0.12 + image * 0.02, 5))
    await turn()
    assert.equal(session.drawnImages(), drawn + 1, 'drawn, never held on the programs')
    assert.equal(shadowsLanded(session.rt.lights), false, 'the programs compile')
    assert.equal(shadowsOn(session.rt), false)
    assert.equal(shadowed(session), false, 'the image of shadowQuality 0')
  }
  assert.equal(session.waitedFor().includes('shadows maps programs'), false, 'no frame waits')
  land()
  await stepUntil(() => shadowsLanded(session.rt.lights), 200, turn)
  assert.equal(shadowsLanded(session.rt.lights), true, 'landed')
  const told = causes.filter((cause) => cause === CAUSE.programLanded).length
  assert.equal(told, 1, 'told once, however many images asked')
  await draw(session.backend, 2)
  assert.equal(shadowed(session), true, 'the shadows swapped in')
})

test("the maps' programs that never answer: the lights without a shadow said once, and the shadows swapped in if they land after (#1720)", async (t) => {
  const world = shadowedWorld(t)
  const { session, land } = await firstImageDrawnOff(world)
  world.modules.page.set('shadows', true)
  await world.served.demand.load()
  const warned = t.mock.method(console, 'warn', () => {})
  t.mock.timers.enable({ apis: ['setTimeout'] })
  session.backend.render(cameraAt(0.1, 5))
  t.mock.timers.tick(PROGRAMS_LATE_MS - 1)
  assert.equal(warned.mock.callCount(), 0, 'not late yet')
  t.mock.timers.tick(1)
  assert.equal(warned.mock.callCount(), 1, 'said')
  assert.match(String(warned.mock.calls[0].arguments[0]), /no light casts a shadow/)
  session.backend.render(cameraAt(0.12, 5))
  t.mock.timers.tick(PROGRAMS_LATE_MS)
  assert.equal(warned.mock.callCount(), 1, 'once')
  t.mock.timers.reset()
  land()
  await stepUntil(() => shadowsLanded(session.rt.lights), 200, turn)
  await draw(session.backend, 2)
  assert.equal(shadowed(session), true, 'the shadows swapped in')
})

test("turned on while the session loads, its code arrived before the first image: that image waits for the maps' programs and is shadowed, as every one after it", async (t) => {
  const { session, land } = await firstImageAsking(shadowedWorld(t))
  assert.equal(asksPrograms(session), true, 'the first image waits for them')
  land()
  await stepUntil(() => shadowsLanded(session.rt.lights), 200, turn)
  assert.equal(shadowsLanded(session.rt.lights), true, 'landed by the first image')
  await draw(session.backend, 1)
  for (let image = 0; image < 3; image++) {
    session.backend.render(cameraAt(0.12 + image * 0.02, 5))
    await turn()
    assert.equal(shadowsOn(session.rt), true)
    assert.equal(shadowed(session), true, 'every image shadowed')
  }
})

test("an ask under way when the preparation lands the maps' programs lands nothing more: told once", async (t) => {
  const { session, land } = await firstImageAsking(shadowedWorld(t))
  assert.equal(asksPrograms(session), true, "the code's ask under way")
  // As a preparation that made them lands them (`prepareShadowPipelines`).
  landShadows(session.rt.lights)
  const causes = heard(session)
  land()
  await turns(20)
  assert.equal(causes.includes(CAUSE.programLanded), false, 'no second landing told')
  assert.equal(shadowsLanded(session.rt.lights), true)
})

test('turned off and on again after the first image, every program compiled: its first image after is shadowed, nothing told', async (t) => {
  const world = shadowedWorld(t)
  const session = world.open()
  world.served.open()
  await session.backend.prepare()
  await draw(session.backend, 2)
  assert.equal(shadowed(session), true)
  world.modules.page.set('shadows', false)
  await draw(session.backend, 1)
  assert.equal(shadowed(session), false, 'off')
  world.modules.page.set('shadows', true)
  const causes = heard(session)
  session.backend.render(cameraAt(0.3, 5))
  await turn()
  assert.equal(shadowsLanded(session.rt.lights), true, 'landed at the ask')
  assert.equal(shadowed(session), true, 'the first image after shadowed')
  assert.equal(causes.includes(CAUSE.programLanded), false, 'nothing to tell')
})

// The ledger follows each of the maps' programs itself: a round whose every compile is refused owes
// a page's read no image. Before, the ledger was handed the round with its refusals settled, which
// ended as landed, and a page's read drew an image for nothing.
test("started after the first image, maps' programs all refused: no landing in the ledger", async (t) => {
  const world = shadowedWorld(t)
  const { session, refuse } = await firstImageDrawnOff(world)
  world.modules.page.set('shadows', true)
  session.backend.render(cameraAt(0.1, 5))
  await stepUntil(() => world.served.demand.arrived, 2000, turn)
  session.backend.render(cameraAt(0.12, 5))
  await turn()
  assert.equal(shadowsLanded(session.rt.lights), false, 'the programs compile')
  const device = session.rt.gpu.device!
  // What landed before the refusal taken, as an image entered takes it.
  swapsLanded(device)
  refuse()
  // Every compile the refusal ends out of the ledger first: the read below is of their outcome.
  await swapsSettled(device)
  await stepUntil(() => shadowsLanded(session.rt.lights), 200, turn)
  assert.equal(
    shadowsLanded(session.rt.lights),
    true,
    'the round over, a refused one asked again where it is used',
  )
  assert.equal(swapsLanded(device), undefined, 'refused: no image owed to a page’s read')
})
