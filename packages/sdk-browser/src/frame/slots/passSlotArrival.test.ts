// T3, the ambient occlusion's code arriving in a session (`./run.ts`, `askPassSlots`), its family served
// by the test behind a gate: a session that wants it from its opening ends its preparation once the
// code arrived, its first images drawn with it; a view that comes to want it later draws on without it,
// no frame held, and draws it the frame after the code arrived; a code refused keeps the view drawing,
// the refusal told once per round; a view that never wants it runs its frames and never loads it. What waits is
// read on the compile ledger of the session's own handle of the device (`claimGpuDevice`), the one
// its frame gate reads.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cameraAt } from '../backend/twoPlaces.fixture.ts'
import { draw, drawnNeverLoading, litSession, servedOcclusion, turn } from './passSlot.fixture.ts'
import {
  drawsOnRefused,
  preparationWaiting,
  readWaitsForCode,
  refusedRound,
} from './slotArrival.fixture.ts'
import { loadOcclusionCode } from '../../modules/ambientOcclusion/kit.fixture.ts'
import { stillClock } from './censusHold.fixture.ts'

/** The round of its code on the compile ledger (`askPassSlots`). */
const CODE = 'ambientOcclusion code'

/** The commands of the occlusion's passes `session` recorded. */
const occlusionPasses = (session: ReturnType<typeof litSession>) =>
  session.passes('ambient occlusion')

test('a session that wants the occlusion ends its preparation once its code arrived, and draws it', async () => {
  const served = servedOcclusion(loadOcclusionCode)
  const session = litSession()
  try {
    // The preparation reaches the frame's asks (`finishPreparation`) after its earlier steps.
    const { preparing } = await preparationWaiting(session, CODE)
    served.open()
    await preparing
    await draw(session.backend, 3)
    assert.ok(occlusionPasses(session) > 0, 'the occlusion is drawn')
  } finally {
    session.close()
    served.restore()
  }
})

test('a view that comes to want the occlusion draws on without it, never held, and a read waits for its code and reads it drawn', async () => {
  const served = servedOcclusion(loadOcclusionCode)
  const session = litSession()
  try {
    // A raw view wants none: the preparation ends with no code asked.
    session.backend.setDiagnostic('clusters')
    await session.backend.prepare()
    await draw(session.backend, 2)
    assert.equal(served.tries(), 0)
    session.backend.setDiagnostic('beauty')
    // A page's read (a flush, as before a capture of the canvas) waits for the code swapped in.
    await readWaitsForCode(session, served, CODE, () =>
      assert.equal(occlusionPasses(session), 0, 'drawn without it while it is on its way'),
    )
    assert.ok(occlusionPasses(session) > 0, 'the image read is drawn with the occlusion')
  } finally {
    session.close()
    served.restore()
  }
})

test('a code refused keeps the view drawing without it, the refusal told once per round, no round asked in its pause', async () => {
  // Every load of the first round refused (its one import); the clock held within the family's
  // pause (`RETRY_AFTER_CAP_MS`): the frames below ask no new round, and nothing waits for one.
  const served = servedOcclusion(() => new Promise(() => {}), 1)
  served.open()
  const session = litSession()
  const before = stillClock(1000)
  try {
    session.backend.setDiagnostic('clusters')
    // The first frame that wants the code asks its first round, refused whole.
    const drawn = await refusedRound(session, served, () => session.backend.setDiagnostic('beauty'))
    await drawsOnRefused(session, served, CODE, drawn, () =>
      assert.equal(occlusionPasses(session), 0),
    )
  } finally {
    before()
    session.close()
    served.restore()
  }
})

test('a view that never wants the occlusion runs its frames and never loads its code', async () => {
  const served = servedOcclusion(loadOcclusionCode)
  const session = litSession()
  session.backend.setDiagnostic('clusters')
  await drawnNeverLoading(served, session, () => assert.equal(occlusionPasses(session), 0))
})

test('a capture of a view that wants the occlusion waits for its code, and its images are drawn with it', async () => {
  const served = servedOcclusion(loadOcclusionCode)
  const session = litSession()
  try {
    // The page's own view is raw: it wants none, and nothing has fetched the code.
    session.backend.setDiagnostic('clusters')
    await session.backend.prepare()
    await draw(session.backend, 2)
    const rastered = session.rastered()
    // A surface capture draws the lit image: its view wants the occlusion.
    const capturing = session.backend.captureSurfaceView(cameraAt(0, 5), { width: 16, height: 16 })
    for (let waited = 0; waited < 2000 && !served.asked(); waited++) await turn()
    assert.ok(served.asked() > 0, 'the capture asks the code')
    for (let waited = 0; waited < 50; waited++) await turn()
    assert.equal(
      session.rastered(),
      rastered,
      'no image of the capture drawn while it is on its way',
    )
    served.open()
    await capturing
    assert.ok(occlusionPasses(session) > 0, "the capture's images are drawn with the occlusion")
  } finally {
    session.close()
    served.restore()
  }
})
