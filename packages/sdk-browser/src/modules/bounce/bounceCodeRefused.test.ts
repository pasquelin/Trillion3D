// A round of the bounce's code refused is the bounce's reason only while that refusal stands: the
// code a later round brings forgets it at its first ask and rigs the probes (`askBounce`), the
// session bouncing once they stand; and a refusal its family rests on while the module is off is no
// refusal of the bounce, which reads no code then (`codeRefused`). The family's loads are the test's
// (`servedFamily`), every load of the first round refused (`HTTP_ATTEMPTS`); the engine's clock held
// within the family's pause, then moved past it (`RETRY_AFTER_CAP_MS`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { HTTP_ATTEMPTS } from '../../geometry/cluster/checked.ts'
import { RETRY_AFTER_CAP_MS } from '../../geometry/cluster/retryCap.ts'
import { stillClock } from '../../frame/slots/censusHold.fixture.ts'
import { draw, settleImages } from '../../frame/slots/passSlot.fixture.ts'
import { bouncedWorld, held, type Session, untilRigged } from './bouncedWorld.fixture.ts'

/** The codes of the failures `session` tells its diagnostics from now on. */
function failuresOf(session: Session) {
  const failures: string[] = []
  const fail = session.rt.diag.diagnosticFailure
  session.rt.diag.diagnosticFailure = (code, error) => {
    failures.push(code)
    fail(code, error)
  }
  return () => failures.filter((code) => code === 'bounce-unavailable').length
}

test('a round refused, the next served: its code forgets the refusal, rigs the probes, and the session bounces', async (t) => {
  const before = stillClock(1000)
  try {
    const world = bouncedWorld(t, {}, HTTP_ATTEMPTS)
    const session = world.open()
    world.served.open()
    await session.backend.prepare()
    await draw(session.backend, 1)
    assert.equal(world.served.refusals(), 1, 'its round refused')
    assert.match(
      session.rt.bounce.reason ?? '',
      /code could not be loaded/,
      'the refusal is the reason',
    )
    const after = stillClock(1000 + RETRY_AFTER_CAP_MS)
    try {
      // The first entry after the pause asks the next round.
      await draw(session.backend, 1)
      await world.served.demand.settled()
      assert.equal(world.served.demand.arrived, true, 'the next round served')
      await untilRigged(session)
      assert.ok(session.rt.bounce.probes, `the probes rigged: ${session.rt.bounce.reason}`)
      await settleImages(session, 3)
      assert.equal(session.rt.bounce.reason, null, 'no refusal kept')
      assert.equal(held(session).wanted, true, 'the session bounces')
    } finally {
      after()
    }
  } finally {
    before()
  }
})

test('a refusal the family rests on while the module is off is kept by no session, nor told', async (t) => {
  const before = stillClock(1000)
  try {
    const world = bouncedWorld(t, {}, HTTP_ATTEMPTS)
    world.modules.page.set('bounce', false)
    const session = world.open()
    const told = failuresOf(session)
    world.served.open()
    await session.backend.prepare()
    // A round refused that no image of this session asked: its family rests.
    world.served.demand.get()
    await world.served.demand.settled()
    assert.equal(world.served.refusals(), 1, 'its round refused')
    await draw(session.backend, 2)
    assert.equal(session.rt.bounce.reason, null, 'no refusal kept while the module is off')
    assert.equal(told(), 0, 'none told')
  } finally {
    before()
  }
})
