// The fog's code arriving in a session (`frame/slots/run.ts`, `askPassSlots`), its family served by
// the test behind a gate: a session whose scene holds a fog sphere ends its preparation once
// the code arrived and draws the volume with it; a volume added once the frames run is drawn without
// the code, no frame held, and a page's read waits for it; a code refused keeps the session drawing,
// the refusal told once per round; a session whose scene holds no fog never loads it. What waits is
// read on the compile ledger of the session's own handle of the device; what the code drew, on the
// view's local volumes, which only the code publishes.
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
import { slotDrawsAgain } from '../../frame/slots/run.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { loadFogCode, sunFogWaiting } from './kit.fixture.ts'
import { fogSession } from './fogSession.fixture.ts'

/** The round of the fog's code on the compile ledger (`askPassSlots`). */
const CODE = 'fog code'

test('a session whose scene holds a fog sphere ends its preparation once the fog’s code arrived, and draws the volume with it', async () => {
  const served = servedFamily('fog', loadFogCode)
  const fog = fogSession()
  await servedRun(served, fog.session, async () => {
    await preparedOnArrival(fog.session, served, CODE, () =>
      assert.equal(
        fog.published(),
        undefined,
        'nothing of the volume drawn while the code is on its way',
      ),
    )
    await draw(fog.session.backend, 2)
    assert.equal(fog.published(), 1, 'the volume drawn by the code')
  })
})

test('a fog volume added once the frames run is drawn without the code, never held, and a read waits for the code and reads it drawn', async () => {
  const served = servedFamily('fog', loadFogCode)
  const fog = fogSession(false)
  await servedRun(served, fog.session, async () => {
    await wantedLater(fog.session, served, CODE, fog.add, () =>
      assert.equal(
        fog.published(),
        undefined,
        'drawn without the volume while the code is on its way',
      ),
    )
    await draw(fog.session.backend, 2)
    assert.equal(fog.published(), 1, 'the volume drawn once the code arrived')
  })
})

test('a code refused keeps the session drawing without the fog’s passes, the refusal told once per round', async () => {
  const served = refusedFamily('fog')
  const fog = fogSession(false)
  await servedRun(served, fog.session, () =>
    refusedDrawingOn(fog.session, served, CODE, fog.add, () =>
      assert.equal(fog.published(), undefined),
    ),
  )
})

test('a session whose scene holds no fog never loads the fog’s code', async () => {
  const served = servedFamily('fog', loadFogCode)
  try {
    served.open()
    // Each session made in its own turn and closed by it: the lit quad, then a store with no volume.
    for (const make of [() => litSession(), () => fogSession(false).session]) {
      const session = make()
      try {
        await drawnAskingNone(served, session)
        assert.equal(session.rt.gpu.fogSphere, undefined)
      } finally {
        session.close()
      }
    }
  } finally {
    served.restore()
  }
})

test('a quiet view is drawn again for the sun’s light pattern of the fog by its code alone', async () => {
  // A code whose function always waits: while it is absent the row's term answers none, whatever
  // the code would say; once it arrived, the code's answer.
  const waiting = { encode() {}, drawsAgain: () => true }
  const served = servedFamily('fog', () => Promise.resolve({ passSlot: waiting }))
  const rt = { gpu: {} } as unknown as WebgpuPagesRuntime
  try {
    assert.equal(served.demand.held(), undefined, 'the code absent')
    assert.equal(slotDrawsAgain(rt, 'fogSunLightPattern'), false, 'the code absent: no run held')
    served.open()
    await served.demand.load()
    assert.equal(slotDrawsAgain(rt, 'fogSunLightPattern'), true, 'the code’s answer once arrived')
  } finally {
    served.restore()
  }
})

test('the fog’s code answers the term by the sun’s light pattern’s wait', async () => {
  const served = servedFamily('fog', loadFogCode)
  try {
    served.open()
    const { passSlot } = await served.demand.load()
    assert.equal(passSlot.drawsAgain, sunFogWaiting, 'the term answered by the function’s wait')
  } finally {
    served.restore()
  }
})
