// The fog's code arriving in a session (`frame/slots/run.ts`, `askPassSlots`), its family served by
// the test behind a gate: a session whose scene holds a local fog volume ends its preparation once
// the code arrived and draws the volume with it; a volume added once the frames run is drawn without
// the code, no frame held, and a page's read waits for it; a code refused keeps the session drawing,
// the refusal told once per round; a session whose scene holds no fog never loads it. What waits is
// read on the compile ledger of the session's own handle of the device; what the code drew, on the
// view's local volumes, which only the code publishes.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  draw,
  litSession,
  preparationWaiting,
  readWaitsForCode,
  refusedRound,
  servedFamily,
} from '../../frame/slots/passSlot.fixture.ts'
import { stillClock } from '../../frame/slots/censusHold.fixture.ts'
import { HTTP_ATTEMPTS } from '../../geometry/cluster/checked.ts'
import { slotDrawsAgain } from '../../frame/slots/run.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { loadFogCode, sunFogWaiting } from './kit.fixture.ts'
import { fogSession } from './fogSession.fixture.ts'

/** The round of the fog's code on the compile ledger (`askPassSlots`). */
const CODE = 'fog code'

test('a session whose scene holds a local fog volume ends its preparation once the fog’s code arrived, and draws the volume with it', async () => {
  const served = servedFamily('fog', loadFogCode)
  const fog = fogSession()
  try {
    const { preparing } = await preparationWaiting(fog.session, CODE)
    assert.equal(
      fog.published(),
      undefined,
      'nothing of the volume drawn while the code is on its way',
    )
    served.open()
    await preparing
    await draw(fog.session.backend, 2)
    assert.equal(fog.published(), 1, 'the volume drawn by the code')
  } finally {
    fog.session.close()
    served.restore()
  }
})

test('a fog volume added once the frames run is drawn without the code, never held, and a read waits for the code and reads it drawn', async () => {
  const served = servedFamily('fog', loadFogCode)
  const fog = fogSession(false)
  try {
    await fog.session.backend.prepare()
    await draw(fog.session.backend, 2)
    assert.equal(served.asked(), 0, 'no volume: the code never asked')
    fog.add()
    await readWaitsForCode(fog.session, served, CODE, () =>
      assert.equal(
        fog.published(),
        undefined,
        'drawn without the volume while the code is on its way',
      ),
    )
    await draw(fog.session.backend, 2)
    assert.equal(fog.published(), 1, 'the volume drawn once the code arrived')
  } finally {
    fog.session.close()
    served.restore()
  }
})

test('a code refused keeps the session drawing without the fog’s passes, the refusal told once per round', async () => {
  // Every load of the first round refused (`HTTP_ATTEMPTS`); the clock held within the family's
  // pause: the frames below ask no new round, and nothing waits for one.
  const served = servedFamily('fog', () => new Promise(() => {}), HTTP_ATTEMPTS)
  let before: (() => void) | undefined
  let fog: ReturnType<typeof fogSession> | undefined
  try {
    served.open()
    const made = (fog = fogSession(false))
    before = stillClock(1000)
    const drawn = await refusedRound(made.session, served, made.add)
    await draw(made.session.backend, 3)
    assert.equal(served.demand.arrived, false)
    assert.equal(served.tries(), HTTP_ATTEMPTS, 'no round asked while its pause runs')
    assert.equal(served.refusals(), 1, 'told once for its round, not at each frame')
    assert.equal(made.session.waitedFor().includes(CODE), false, 'no frame waits')
    assert.equal(made.published(), undefined)
    assert.ok(made.session.drawnImages() > drawn, 'the session draws on after the refusal')
  } finally {
    before?.()
    fog?.session.close()
    served.restore()
  }
})

test('a session whose scene holds no fog never loads the fog’s code', async () => {
  const served = servedFamily('fog', loadFogCode)
  try {
    served.open()
    // Each session made in its own turn and closed by it: the lit quad, then a store with no volume.
    for (const make of [() => litSession(), () => fogSession(false).session]) {
      const session = make()
      try {
        await session.backend.prepare()
        await draw(session.backend, 3)
        assert.equal(session.rt.gpu.localFog, undefined)
      } finally {
        session.close()
      }
    }
    assert.equal(served.tries(), 0, 'the family never loaded')
    assert.equal(served.demand.arrived, false)
  } finally {
    served.restore()
  }
})

test('a quiet view is drawn again for the sun’s light function of the fog by its code alone', async () => {
  // A code whose function always waits: while it is absent the row's term answers none, whatever
  // the code would say; once it arrived, the code's answer.
  const waiting = { encode() {}, drawsAgain: () => true }
  const served = servedFamily('fog', () => Promise.resolve({ passSlot: waiting }))
  const rt = { gpu: {} } as unknown as WebgpuPagesRuntime
  try {
    assert.equal(served.demand.held(), undefined, 'the code absent')
    assert.equal(slotDrawsAgain(rt, 'fogSunLightFunction'), false, 'the code absent: no run held')
    served.open()
    await served.demand.load()
    assert.equal(slotDrawsAgain(rt, 'fogSunLightFunction'), true, 'the code’s answer once arrived')
  } finally {
    served.restore()
  }
})

test('the fog’s code answers the term by the sun’s light function’s wait', async () => {
  const served = servedFamily('fog', loadFogCode)
  try {
    served.open()
    const { passSlot } = await served.demand.load()
    assert.equal(passSlot.drawsAgain, sunFogWaiting, 'the term answered by the function’s wait')
  } finally {
    served.restore()
  }
})
