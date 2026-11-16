// T3, the subsurface scattering's code arriving in a session (`frame/slots/run.ts`, `askPassSlots`),
// its family served by the test behind a gate, over the lit quad wearing a thin sheet that transmits
// — a surface whose view carries the subsurface target the passes draw over. The row asks of the
// surfaces the resident clusters wear (`wantsSubsurface`), whose records the images' cut writes:
// the preparation, ahead of the first image, knows none of them, and the code is asked by the first
// image after its cut wrote them. Meanwhile the frames go on without it, none waiting for the code,
// and a page's read waits for it and reads the scattering drawn; a view whose module comes on draws
// the same way; a code refused keeps the view drawing, the refusal told once for its round; a world
// whose module is off runs its frames and never loads it. What waits is read on the compile ledger of
// the session's own handle of the device, the one its frame gate reads.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  draw,
  readWaitsForCode,
  refusedRound,
  servedFamily,
} from '../../frame/slots/passSlot.fixture.ts'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { stillClock } from '../../frame/slots/censusHold.fixture.ts'
import { HTTP_ATTEMPTS } from '../../geometry/cluster/checked.ts'
import { createSubsurfaceGate } from './world/engine.ts'
import { scatteredUntilDrawn, scatterings, sheetSession } from './subsurfaceSession.fixture.ts'
import { loadSubsurfaceCode } from './kit.fixture.ts'

/** The round of its code on the compile ledger (`askPassSlots`). */
const CODE = 'subsurface code'

/** Asserts no scattering drawn by `session` while its code is on its way. */
const drawnWithout = (session: Parameters<typeof scatterings>[0]) => () =>
  assert.equal(scatterings(session), 0, 'drawn without it while its code is on its way')

test('a session whose surfaces carry the model draws on without its code, never held, and a read waits for it and reads it drawn', async () => {
  const served = servedFamily('subsurface', loadSubsurfaceCode)
  const session = sheetSession()
  try {
    await session.backend.prepare()
    // The first image's cut writes the clusters' records; the image after asks the code.
    await readWaitsForCode(session, served, CODE, drawnWithout(session), 3)
    assert.ok(served.asked() > 0, 'its code asked')
    assert.ok(await scatteredUntilDrawn(session), 'the scattering drawn once its code arrived')
  } finally {
    session.close()
    served.restore()
  }
})

test('a view whose module comes on draws on without the code, never held, and a read waits for it and reads it drawn', async () => {
  const served = servedFamily('subsurface', loadSubsurfaceCode)
  const gate = createSubsurfaceGate()
  gate.drawn = false
  const session = sheetSession(gate)
  try {
    await session.backend.prepare()
    await draw(session.backend, 3)
    assert.equal(served.tries(), 0, 'off: the code never asked')
    gate.drawn = true
    await readWaitsForCode(session, served, CODE, drawnWithout(session))
    assert.ok(await scatteredUntilDrawn(session), 'the scattering drawn once its code arrived')
  } finally {
    session.close()
    served.restore()
  }
})

test('a code refused keeps the view drawing without it, the refusal told once for its round, no round asked in its pause', async () => {
  // Every load of the first round refused (`HTTP_ATTEMPTS`); the clock held within the family's
  // pause: the frames below ask no new round, and nothing waits for one.
  const served = servedFamily('subsurface', () => new Promise(() => {}), HTTP_ATTEMPTS)
  served.open()
  const gate = createSubsurfaceGate()
  gate.drawn = false
  const session = sheetSession(gate)
  const before = stillClock(1000)
  try {
    // An image with the module off writes the clusters' records; the module turned on, the next
    // image asks the code.
    const drawn = await refusedRound(session, served, () => {
      session.backend.render(cameraAt(0.05, 5))
      gate.drawn = true
    })
    await draw(session.backend, 3)
    assert.equal(served.demand.arrived, false)
    assert.equal(served.tries(), HTTP_ATTEMPTS, 'no round asked while its pause runs')
    assert.equal(served.refusals(), 1, 'told once for its round, not at each frame')
    assert.equal(session.waitedFor().includes(CODE), false, 'no frame waits')
    assert.equal(scatterings(session), 0)
    assert.ok(session.drawnImages() > drawn, 'the view draws on after the refusal')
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
