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
import { turns } from '../../../../../tests/kit/turns.ts'
import {
  draw,
  drawnNeverLoading,
  litSession,
  refusedFamily,
  servedOcclusion,
  servedRun,
  turn,
} from './passSlot.fixture.ts'
import { preparedOnArrival, refusedDrawingOn, wantedLater } from './slotArrival.fixture.ts'
import { loadOcclusionCode } from '../../modules/ambientOcclusion/kit.fixture.ts'

/** The round of its code on the compile ledger (`askPassSlots`). */
const CODE = 'ambientOcclusion code'

/** The commands of the occlusion's passes `session` recorded. */
const occlusionPasses = (session: ReturnType<typeof litSession>) =>
  session.passes('ambient occlusion')

test('a session that wants the occlusion ends its preparation once its code arrived, and draws it', async () => {
  const served = servedOcclusion(loadOcclusionCode)
  const session = litSession()
  await servedRun(served, session, async () => {
    // The preparation reaches the frame's asks (`finishPreparation`) after its earlier steps.
    await preparedOnArrival(session, served, CODE)
    await draw(session.backend, 3)
    assert.ok(occlusionPasses(session) > 0, 'the occlusion is drawn')
  })
})

test('a view that comes to want the occlusion draws on without it, never held, and a read waits for its code and reads it drawn', async () => {
  const served = servedOcclusion(loadOcclusionCode)
  const session = litSession()
  await servedRun(served, session, async () => {
    // A raw view wants none: the preparation ends with no code asked; a page's read (a flush, as
    // before a capture of the canvas) waits for the code swapped in.
    session.backend.setDiagnostic('clusters')
    await wantedLater(
      session,
      served,
      CODE,
      () => session.backend.setDiagnostic('beauty'),
      () => assert.equal(occlusionPasses(session), 0, 'drawn without it while it is on its way'),
    )
    assert.ok(occlusionPasses(session) > 0, 'the image read is drawn with the occlusion')
  })
})

test('a code refused keeps the view drawing without it, the refusal told once per round, no round asked in its pause', async () => {
  const served = refusedFamily('ambientOcclusion')
  const session = litSession()
  // Raw once the clock is held; the first frame that wants the code asks its first round, refused
  // whole.
  await servedRun(served, session, () =>
    refusedDrawingOn(
      session,
      served,
      CODE,
      () => session.backend.setDiagnostic('beauty'),
      () => assert.equal(occlusionPasses(session), 0),
      () => session.backend.setDiagnostic('clusters'),
    ),
  )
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
  await servedRun(served, session, async () => {
    // The page's own view is raw: it wants none, and nothing has fetched the code.
    session.backend.setDiagnostic('clusters')
    await session.backend.prepare()
    await draw(session.backend, 2)
    const rastered = session.rastered()
    // A surface capture draws the lit image: its view wants the occlusion.
    const capturing = session.backend.captureSurfaceView(cameraAt(0, 5), { width: 16, height: 16 })
    for (let waited = 0; waited < 2000 && !served.asked(); waited++) await turn()
    assert.ok(served.asked() > 0, 'the capture asks the code')
    await turns(50)
    assert.equal(
      session.rastered(),
      rastered,
      'no image of the capture drawn while it is on its way',
    )
    served.open()
    await capturing
    assert.ok(occlusionPasses(session) > 0, "the capture's images are drawn with the occlusion")
  })
})
