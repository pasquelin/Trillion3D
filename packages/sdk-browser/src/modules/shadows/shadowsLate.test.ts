// The maps' programs a device never answers for: nothing limits the wait, so it is said once on the
// console, by the code's ask as by the preparation — never where no light would take a shadow, and
// then at the image that asks the shadows again —; the shadows come once the programs land, and the
// wait keeps no closed session.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { draw, turn } from '../../frame/slots/passSlot.fixture.ts'
import { shadowsLanded } from '../../lighting/shadows/pagedShadow/frame/pagedShadowGates.ts'
import { stepUntil } from '../../../../../tests/kit/turns.ts'
import { programWait } from './latePrograms.ts'
import { gcOf } from '../../../../math/src/collector.fixture.ts'
import {
  compilesHeld,
  firstImageDrawnOff,
  shadowed,
  shadowedWorld,
  type Session,
} from './shadowedWorld.fixture.ts'

const LATE_MS = 10_000

/** What the console was warned of from now on, the timers the test's to move. */
function warnings(t: TestContext) {
  const warned = t.mock.method(console, 'warn', () => {})
  t.mock.timers.enable({ apis: ['setTimeout'] })
  return () =>
    warned.mock.calls.filter(({ arguments: [said] }) =>
      /no light casts a shadow/i.test(String(said)),
    ).length
}

/** A session drawn while its shadows module was off, the module turned on, its programs held and
 *  asked by an image. */
async function programsHeld(t: TestContext) {
  const world = shadowedWorld(t)
  const { session, land } = await firstImageDrawnOff(world)
  world.modules.page.set('shadows', true)
  await world.served.demand.load()
  const said = warnings(t)
  session.backend.render(cameraAt(0.1, 5))
  return { session, land, said }
}

/** `quality` written as the session's `shadowQuality`. */
const writeQuality = ({ rt }: Session, quality: number) =>
  void Object.assign(rt.context, { shadowQuality: quality })

test('programs that never answer are said once, and the shadows come if they land after (#1720)', async (t) => {
  const { session, land, said } = await programsHeld(t)
  t.mock.timers.tick(LATE_MS - 1)
  assert.equal(said(), 0, 'not late yet')
  t.mock.timers.tick(1)
  assert.equal(said(), 1)
  session.backend.render(cameraAt(0.12, 5))
  t.mock.timers.tick(LATE_MS)
  assert.equal(said(), 1, 'once')
  t.mock.timers.reset()
  land()
  await stepUntil(() => shadowsLanded(session.rt.lights), 200, turn)
  await draw(session.backend, 2)
  assert.equal(shadowed(session), true, 'the shadows swapped in')
})

test('late while the page asks no shadow: nothing said, until an image asks them again (#1720)', async (t) => {
  const { session, said } = await programsHeld(t)
  writeQuality(session, 0)
  t.mock.timers.tick(LATE_MS)
  session.backend.render(cameraAt(0.12, 5))
  assert.equal(said(), 0, 'the page asked none')
  writeQuality(session, 5)
  session.backend.render(cameraAt(0.14, 5))
  assert.equal(said(), 1, 'asked again, still not answered')
  session.backend.render(cameraAt(0.16, 5))
  assert.equal(said(), 1, 'once')
})

test('a preparation whose shadow programs never answer says it, and ends once they land (#1720)', async (t) => {
  const world = shadowedWorld(t)
  const session = world.open()
  // The other programs of the preparation answer; the maps' alone are held.
  const { hold, land, landApart } = compilesHeld(session, (label) => /shadow/i.test(label))
  world.served.open()
  await world.served.demand.load()
  hold()
  land()
  const said = warnings(t)
  const prepared = session.backend.prepare()
  await stepUntil(() => (t.mock.timers.tick(1000), said() > 0), 400, turn)
  assert.equal(said(), 1)
  t.mock.timers.reset()
  landApart()
  await prepared
  assert.equal(shadowsLanded(session.rt.lights), true)
})

/** A session's word whose wait nothing keeps once this returns. */
function waitLeft() {
  const rt = { lights: {}, context: {}, run: { diagnostic: 'beauty' }, signal: undefined }
  programWait(rt as never)
  return new WeakRef(rt)
}

test('a closed session leaves before its wait is late (#1720)', async () => {
  const session = waitLeft()
  const gc = gcOf()
  for (let round = 0; round < 3; round++) {
    await turn()
    gc()
  }
  assert.equal(session.deref(), undefined)
})
