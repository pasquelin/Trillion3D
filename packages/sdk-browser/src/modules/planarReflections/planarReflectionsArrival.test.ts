// The planar reflections' code arriving in a session (`frame/slots/run.ts`, `askPassSlots`), its
// family served by the test behind a gate: a session whose scene holds a planar reflection ends its
// preparation once the code arrived, its mirrored view drawn from its first images; a scene that
// comes to hold one later draws on without the code, no frame held, no mirrored view made, and a
// page's read waits for the code; a scene with none never loads it; the code's release gives back
// every mirrored view and what it holds, and the session's close does too. What waits is read on
// the compile ledger of the session's own handle of the device.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  draw,
  preparationWaiting,
  readWaitsForCode,
  servedFamily,
} from '../../frame/slots/passSlot.fixture.ts'
import { FLOOR_MIRROR, planarSession } from './planarSession.fixture.ts'
import { loadPlanarReflectionsCode } from './kit.fixture.ts'

/** The round of its code on the compile ledger (`askPassSlots`). */
const CODE = 'planarReflections code'

test('a session whose scene holds a planar reflection ends its preparation once the code arrived, and draws its mirror', async () => {
  const served = servedFamily('planarReflections', loadPlanarReflectionsCode)
  const session = planarSession()
  try {
    const { preparing } = await preparationWaiting(session, CODE)
    served.open()
    await preparing
    await draw(session.backend, 3)
    assert.equal(session.views(), 1, 'its mirrored view held')
    assert.ok(session.alive() > 0, 'its image and blocks held')
    assert.ok(session.prefiltered() > 0, 'its image prefiltered')
  } finally {
    await session.close()
    served.restore()
  }
})

test('a scene that comes to hold a planar reflection draws on without the code, and a read waits for it', async () => {
  const served = servedFamily('planarReflections', loadPlanarReflectionsCode)
  const session = planarSession(false)
  try {
    await session.backend.prepare()
    await draw(session.backend, 2)
    assert.equal(served.tries(), 0, 'no planar reflection: nothing fetched')
    session.store.add(FLOOR_MIRROR)
    await readWaitsForCode(session, served, CODE, () =>
      assert.equal(session.views(), 0, 'no mirrored view while its code is on its way'),
    )
    await draw(session.backend, 2)
    assert.equal(session.views(), 1, 'its mirrored view made once its code arrived')
  } finally {
    await session.close()
    served.restore()
  }
})

test('a scene with no planar reflection runs its frames and never loads their code', async () => {
  const served = servedFamily('planarReflections', loadPlanarReflectionsCode)
  served.open()
  const session = planarSession(false)
  try {
    await session.backend.prepare()
    await draw(session.backend, 3)
    assert.equal(served.tries(), 0, 'its family never loaded')
    assert.deepEqual([session.views(), session.alive(), session.prefiltered()], [0, 0, 0])
  } finally {
    await session.close()
    served.restore()
  }
})

test("the code's release gives back every mirrored view and all it holds; the close too", async () => {
  const served = servedFamily('planarReflections', loadPlanarReflectionsCode)
  served.open()
  const session = planarSession()
  try {
    await session.backend.prepare()
    await draw(session.backend, 2)
    assert.equal(session.views(), 1, 'its mirrored view held')
    assert.equal(session.backend.releasePassSlot('planarReflections'), true, 'it held some')
    assert.equal(session.views(), 0, 'the mirrored view left at once')
    await session.givenBack()
    assert.equal(session.alive(), 0, 'all it held destroyed')
    assert.equal(session.backend.releasePassSlot('planarReflections'), false, 'nothing left')
    await draw(session.backend, 2)
    assert.equal(session.views(), 1, 'the next image makes it again')
  } finally {
    await session.close()
    served.restore()
  }
  assert.equal(session.alive(), 0, 'the close gives back what they held')
})
