// T3, the subsurface scattering's code arriving in a session (`frame/slots/run.ts`, `askPassSlots`), its family served by the test
// behind a gate, over the lit quad wearing a thin sheet that transmits — a surface whose view carries the subsurface target, which the
// pass draws over —: a session that wants it from its opening ends its preparation once the code arrived, its first images drawn with
// it; a view that comes to want it later — its module switched on — draws on without it, no frame held, and draws it once the code
// arrived; a code refused keeps the view drawing, the refusal told once; a world whose module is off runs its frames and never loads
// it. What waits is read on the compile ledger of the session's own handle of the device, the one its
// frame gate reads.
import test from 'node:test'
import assert from 'node:assert/strict'
import { draw, servedFamily, turn } from '../../frame/slots/passSlot.fixture.ts'
import { stillClock } from '../../frame/slots/censusHold.fixture.ts'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { HTTP_ATTEMPTS } from '../../geometry/cluster/checked.ts'
import { RETRY_AFTER_CAP_MS } from '../../geometry/cluster/retryCap.ts'
import { createSubsurfaceGate } from './world/engine.ts'
import { scatterings, sheetSession } from './subsurfaceSession.fixture.ts'
import { loadSubsurfaceCode } from './kit.fixture.ts'

/** The round of its code on the compile ledger (`askPassSlots`). */
const CODE = 'subsurface code'

test('a session that wants the scattering ends its preparation once its code arrived, and draws it', async () => {
  const served = servedFamily('subsurface', loadSubsurfaceCode)
  const session = sheetSession()
  try {
    let prepared = false
    const preparing = session.backend.prepare().then(() => void (prepared = true))
    const asked = () => session.waitedFor().includes(CODE)
    for (let waited = 0; waited < 2000 && !asked(); waited++) await turn()
    assert.ok(asked(), 'the frames wait for the code')
    for (let waited = 0; waited < 50; waited++) await turn()
    assert.equal(prepared, false, 'the preparation waits for the code')
    served.open()
    await preparing
    await draw(session.backend, 3)
    assert.ok(scatterings(session) > 0, 'the scattering is drawn')
  } finally {
    session.close()
    served.restore()
  }
})

test('a view whose module comes on draws on without the code, never held, and draws it once the code arrived', async () => {
  const served = servedFamily('subsurface', loadSubsurfaceCode)
  const gate = createSubsurfaceGate()
  gate.drawn = false
  const session = sheetSession(gate)
  try {
    await session.backend.prepare()
    await draw(session.backend, 2)
    assert.equal(served.tries(), 0, 'off: the code never asked')
    gate.drawn = true
    await draw(session.backend, 2)
    assert.equal(session.waitedFor().includes(CODE), false, 'no frame waits')
    assert.equal(scatterings(session), 0, 'drawn without it while it is on its way')
    served.open()
    await served.demand.load()
    await draw(session.backend, 3)
    assert.ok(scatterings(session) > 0, 'drawn once the code arrived')
  } finally {
    session.close()
    served.restore()
  }
})

test('a code refused keeps the view drawing without it, the refusal told once', async () => {
  // Every load of the first round refused (`HTTP_ATTEMPTS`), and the round after it never served: the clock held, then moved past the
  // family's pause (`RETRY_AFTER_CAP_MS`), so the next round starts at the next ask with no real wait, and stays on its way.
  const served = servedFamily('subsurface', () => new Promise(() => {}), HTTP_ATTEMPTS)
  served.open()
  const gate = createSubsurfaceGate()
  gate.drawn = false
  const session = sheetSession(gate)
  const before = stillClock(1000)
  try {
    await session.backend.prepare()
    gate.drawn = true
    session.backend.render(cameraAt(0.1, 5))
    await served.demand.settled()
    assert.equal(served.refusals(), 1)
    const after = stillClock(1000 + RETRY_AFTER_CAP_MS)
    try {
      const drawn = session.drawnImages()
      await draw(session.backend, 3)
      assert.equal(served.demand.arrived, false)
      assert.equal(served.tries(), HTTP_ATTEMPTS + 1, 'the next round asked, on its way')
      assert.equal(served.refusals(), 1, 'told once, not at each frame')
      assert.equal(session.waitedFor().includes(CODE), false, 'no frame waits')
      assert.equal(scatterings(session), 0)
      assert.ok(session.drawnImages() > drawn, 'the view draws on after the refusal')
    } finally {
      after()
    }
  } finally {
    before()
    session.close()
    served.restore()
  }
})

test('a world whose subsurface module is off runs its frames and never loads its code', async () => {
  const served = servedFamily('subsurface', loadSubsurfaceCode)
  served.open()
  const gate = createSubsurfaceGate()
  gate.drawn = false
  const session = sheetSession(gate)
  try {
    await session.backend.prepare()
    await draw(session.backend, 3)
    assert.equal(served.tries(), 0, 'its family never loaded')
    assert.equal(served.demand.arrived, false)
    assert.equal(scatterings(session), 0)
    assert.ok(session.drawnImages() > 0, 'the view is drawn')
  } finally {
    session.close()
    served.restore()
  }
})
