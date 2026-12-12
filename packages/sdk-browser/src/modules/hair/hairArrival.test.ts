// The hair strands' code arriving in a session (`frame/slots/run.ts`, `askPassSlots`), its family
// served by the test behind a gate: a session whose cache carries strands, on, ends its preparation
// once the code arrived and draws them with it — their file read by their code at their point —; a
// session whose strands are switched on once its frames run draws on without the code, no frame
// held, and a page's read waits for it; a code refused keeps the session drawing, the refusal told
// once per round; a cache that carries none, or strands off, never loads it. What waits is read on
// the compile ledger of the session's own handle of the device.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  draw,
  drawnAskingNone,
  litSession,
  refusedFamily,
  servedFamily,
  servedRun,
} from '../../frame/slots/passSlot.fixture.ts'
import {
  preparedOnArrival,
  refusedDrawingOn,
  wantedLater,
} from '../../frame/slots/slotArrival.fixture.ts'
import { loadHairCode } from './kit.fixture.ts'
import { groomSession } from './hairSession.fixture.ts'

/** The round of their code on the compile ledger (`askPassSlots`). */
const CODE = 'hair code'

test('a session whose cache carries strands ends its preparation once their code arrived, and draws them with it', async () => {
  const served = servedFamily('hair', loadHairCode)
  const groom = groomSession()
  await servedRun(served, groom.session, async () => {
    await preparedOnArrival(groom.session, served, CODE, () =>
      assert.equal(groom.reads(), 0, 'nothing of the strands read while their code is on its way'),
    )
    await draw(groom.session.backend, 2)
    assert.equal(groom.reads(), 1, 'their file read by their code, once')
  })
})

test('strands switched on once the frames run are drawn without their code, never held, and a read waits for the code and reads them drawn', async () => {
  const served = servedFamily('hair', loadHairCode)
  const groom = groomSession(false)
  await servedRun(served, groom.session, async () => {
    await wantedLater(
      groom.session,
      served,
      CODE,
      () => groom.switchStrands(true),
      () =>
        assert.equal(groom.reads(), 0, 'drawn without the strands while their code is on its way'),
    )
    await draw(groom.session.backend, 2)
    assert.equal(groom.reads(), 1, 'their file read by their code once it arrived')
  })
})

test('a code refused keeps the session drawing without the strands, the refusal told once per round', async () => {
  const served = refusedFamily('hair')
  const groom = groomSession(false)
  await servedRun(served, groom.session, () =>
    refusedDrawingOn(
      groom.session,
      served,
      CODE,
      () => groom.switchStrands(true),
      () => assert.equal(groom.reads(), 0),
    ),
  )
})

test('a cache that carries no strands, or strands switched off, never loads their code', async () => {
  const served = servedFamily('hair', loadHairCode)
  try {
    served.open()
    let reads = () => 0
    // Each session made in its own turn and closed by it: one whose cache carries none, then one
    // whose strands are off.
    const sessions = [
      () => litSession({ hairStrands: true }),
      () => {
        const off = groomSession(false)
        reads = off.reads
        return off.session
      },
    ]
    for (const make of sessions) {
      const session = make()
      try {
        await drawnAskingNone(served, session)
      } finally {
        session.close()
      }
    }
    assert.equal(reads(), 0)
  } finally {
    served.restore()
  }
})
