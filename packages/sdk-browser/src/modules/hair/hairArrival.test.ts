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
  servedFamily,
} from '../../frame/slots/passSlot.fixture.ts'
import {
  drawsOnRefused,
  preparationWaiting,
  readWaitsForCode,
  refusedRound,
} from '../../frame/slots/slotArrival.fixture.ts'
import { stillClock } from '../../frame/slots/censusHold.fixture.ts'
import { loadHairCode } from './kit.fixture.ts'
import { groomSession } from './hairSession.fixture.ts'

/** The round of their code on the compile ledger (`askPassSlots`). */
const CODE = 'hair code'

test('a session whose cache carries strands ends its preparation once their code arrived, and draws them with it', async () => {
  const served = servedFamily('hair', loadHairCode)
  const groom = groomSession()
  try {
    const { preparing } = await preparationWaiting(groom.session, CODE)
    assert.equal(groom.reads(), 0, 'nothing of the strands read while their code is on its way')
    served.open()
    await preparing
    await draw(groom.session.backend, 2)
    assert.equal(groom.reads(), 1, 'their file read by their code, once')
  } finally {
    groom.session.close()
    served.restore()
  }
})

test('strands switched on once the frames run are drawn without their code, never held, and a read waits for the code and reads them drawn', async () => {
  const served = servedFamily('hair', loadHairCode)
  const groom = groomSession(false)
  try {
    await groom.session.backend.prepare()
    await draw(groom.session.backend, 2)
    assert.equal(served.asked(), 0, 'switched off: their code never asked')
    groom.switchStrands(true)
    await readWaitsForCode(groom.session, served, CODE, () =>
      assert.equal(groom.reads(), 0, 'drawn without the strands while their code is on its way'),
    )
    await draw(groom.session.backend, 2)
    assert.equal(groom.reads(), 1, 'their file read by their code once it arrived')
  } finally {
    groom.session.close()
    served.restore()
  }
})

test('a code refused keeps the session drawing without the strands, the refusal told once per round', async () => {
  // Every load of the first round refused (its one import); the clock held within the family's
  // pause: the frames below ask no new round, and nothing waits for one.
  const served = servedFamily('hair', () => new Promise(() => {}), 1)
  let before: (() => void) | undefined
  let groom: ReturnType<typeof groomSession> | undefined
  try {
    served.open()
    const made = (groom = groomSession(false))
    before = stillClock(1000)
    const drawn = await refusedRound(made.session, served, () => made.switchStrands(true))
    await drawsOnRefused(made.session, served, CODE, drawn, () => assert.equal(made.reads(), 0))
  } finally {
    before?.()
    groom?.session.close()
    served.restore()
  }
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
