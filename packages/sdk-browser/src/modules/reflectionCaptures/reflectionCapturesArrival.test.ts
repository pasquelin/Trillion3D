// The reflection captures' code arriving in a session (`frame/slots/run.ts`, `askPassSlots`), its
// family served by the test behind a gate: a session whose scene holds a capture ends its
// preparation once the code arrived, the capture made after its first images; a scene that comes to
// hold one later draws on without the code, no frame held, no capture made, and a page's read waits
// for the code; a scene with no capture, or with the setting off, never loads it; the code's release
// gives back all the captures hold, destroyed at once outside a frame, and the session's close does
// too. What waits is read on the compile ledger of the session's own handle of the device.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  preparationWaiting,
  readWaitsForCode,
  servedFamily,
} from '../../frame/slots/passSlot.fixture.ts'
import { capturesSession, drawnUntil, HALL } from './capturesSession.fixture.ts'
import { loadReflectionCapturesCode } from './kit.fixture.ts'

/** The round of its code on the compile ledger (`askPassSlots`). */
const CODE = 'reflectionCaptures code'

test('a session whose scene holds a capture ends its preparation once the code arrived, and makes the capture', async () => {
  const served = servedFamily('reflectionCaptures', loadReflectionCapturesCode)
  const session = capturesSession()
  try {
    const { preparing } = await preparationWaiting(session, CODE)
    served.open()
    await preparing
    await drawnUntil(session, () => session.made() > 0)
    assert.equal(session.made(), 1, 'the capture made and read')
    assert.ok(session.alive() > 0, 'its cubes held')
  } finally {
    await session.close()
    served.restore()
  }
})

test('a scene that comes to hold a capture draws on without the code, and a read waits for it', async () => {
  const served = servedFamily('reflectionCaptures', loadReflectionCapturesCode)
  const session = capturesSession({}, false)
  try {
    await session.backend.prepare()
    await session.draw(2)
    assert.equal(served.tries(), 0, 'no capture: nothing fetched')
    session.captures.add(HALL)
    await readWaitsForCode(session, served, CODE, () =>
      assert.equal(session.made(), 0, 'no capture while its code is on its way'),
    )
    await drawnUntil(session, () => session.made() > 0)
    assert.equal(session.made(), 1, 'the capture made once its code arrived')
  } finally {
    await session.close()
    served.restore()
  }
})

test("a scene with no capture, or the setting off, runs its frames and never loads the captures' code", async () => {
  const served = servedFamily('reflectionCaptures', loadReflectionCapturesCode)
  served.open()
  for (const session of [
    capturesSession({}, false),
    capturesSession({ reflectionCaptures: false }),
  ])
    try {
      await session.backend.prepare()
      await session.draw(3)
      assert.equal(served.tries(), 0, 'its family never loaded')
      assert.deepEqual([session.made(), session.alive()], [0, 0])
    } finally {
      await session.close()
    }
  served.restore()
})

test("the code's release gives back all the captures hold, destroyed at once outside a frame; the close too", async () => {
  const served = servedFamily('reflectionCaptures', loadReflectionCapturesCode)
  served.open()
  const session = capturesSession()
  try {
    await session.backend.prepare()
    await drawnUntil(session, () => session.made() > 0)
    assert.ok(session.alive() > 0, 'its cubes held')
    assert.equal(session.backend.releasePassSlot('reflectionCaptures'), true, 'it held some')
    assert.deepEqual([session.made(), session.alive()], [0, 0], 'all given back, none read')
    assert.equal(session.backend.releasePassSlot('reflectionCaptures'), false, 'nothing left')
    await drawnUntil(session, () => session.made() > 0)
    assert.equal(session.made(), 1, 'the next image looks at the scene and makes it again')
  } finally {
    await session.close()
    served.restore()
  }
  assert.equal(session.alive(), 0, 'the close gives back what they held')
})
