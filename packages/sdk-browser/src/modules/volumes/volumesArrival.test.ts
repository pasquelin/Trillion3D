// The heterogeneous volumes' code arriving in a session (`frame/slots/run.ts`, `askPassSlots`), its
// family served by the test behind a gate: a session whose store holds a volume from its opening ends
// its preparation once the code arrived, its first image calling it at each of its points; a volume
// declared later is drawn without, no frame held, and with it from the image after the code arrived;
// a code refused keeps the view drawing, the refusal told once per round; a session that holds no
// volume runs its frames and never loads it. What waits is read on the compile ledger of the session's own handle
// of the device (`claimGpuDevice`), the one its frame gate reads.
import test from 'node:test'
import assert from 'node:assert/strict'
import { draw, servedFamily, turn } from '../../frame/slots/passSlot.fixture.ts'
import { stillClock } from '../../frame/slots/censusHold.fixture.ts'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { HTTP_ATTEMPTS } from '../../geometry/cluster/checked.ts'
import { IMAGE_POINTS, SMOKE, servedVolumes, volumesSession } from './session.fixture.ts'

/** The name the volumes' code is tracked under on the compile ledger (`run.ts`, `CODE_LABELS`). */
const CODE = 'volumes code'

test('a session that holds a volume ends its preparation once their code arrived, and calls it from its first image', async () => {
  const points: string[] = []
  const served = servedVolumes(points)
  const session = volumesSession()
  try {
    let prepared = false
    const preparing = session.backend.prepare().then(() => void (prepared = true))
    // The preparation reaches the frame's asks (`finishPreparation`) after its earlier steps.
    const asked = () => session.waitedFor().includes(CODE)
    for (let waited = 0; waited < 2000 && !asked(); waited++) await turn()
    assert.ok(asked(), 'the frames wait for the code')
    for (let waited = 0; waited < 50; waited++) await turn()
    assert.equal(prepared, false, 'the preparation waits for the code')
    assert.deepEqual(points, [], 'nothing called before it arrived')
    served.open()
    await preparing
    await draw(session.backend, 1)
    assert.deepEqual(points.slice(0, 3), IMAGE_POINTS, "the first image calls it at each point, in the frame's order")
    assert.equal(points.length % 3, 0, 'every image at each of its points')
    assert.equal(session.viewHeld(), true, 'the view holds its volumes')
    assert.equal(session.file.reads(), 1, 'their file asked once')
  } finally {
    session.close()
    served.restore()
  }
})

test('a volume declared later is drawn without its code, never held, and with it once it arrived', async () => {
  const points: string[] = []
  const served = servedVolumes(points)
  const session = volumesSession([])
  try {
    // No volume: the preparation ends with no code asked.
    await session.backend.prepare()
    await draw(session.backend, 2)
    assert.equal(served.tries(), 0)
    session.store.add(SMOKE)
    const drawn = session.drawnImages()
    await draw(session.backend, 2)
    assert.equal(session.waitedFor().includes(CODE), false, 'no frame waits')
    assert.ok(session.drawnImages() > drawn, 'the images go on')
    assert.deepEqual([points.length, session.viewHeld()], [0, false], 'drawn without it meanwhile')
    served.open()
    await served.demand.load()
    await draw(session.backend, 3)
    assert.deepEqual(points.slice(0, 3), IMAGE_POINTS, 'called once its code arrived')
    assert.equal(session.viewHeld(), true)
  } finally {
    session.close()
    served.restore()
  }
})

test('a code refused keeps the view drawing without it, told once per round, no round asked in its pause', async () => {
  // Every load of the first round refused (`HTTP_ATTEMPTS`); the clock held within the family's
  // pause (`RETRY_AFTER_CAP_MS`): the frames below ask no new round, and nothing waits for one.
  const served = servedFamily('volumes', () => new Promise(() => {}), HTTP_ATTEMPTS)
  served.open()
  const session = volumesSession([])
  const before = stillClock(1000)
  try {
    await session.backend.prepare()
    session.store.add(SMOKE)
    // The first frame that wants the code asks its first round, refused whole.
    session.backend.render(cameraAt(0.1, 5))
    await served.demand.settled()
    assert.equal(served.refusals(), 1)
    const drawn = session.drawnImages()
    await draw(session.backend, 3)
    assert.equal(served.demand.arrived, false)
    assert.equal(served.tries(), HTTP_ATTEMPTS, 'no round asked while its pause runs')
    assert.equal(served.refusals(), 1, 'told once for its round, not at each frame')
    assert.equal(session.waitedFor().includes(CODE), false, 'no frame waits')
    assert.deepEqual([session.viewHeld(), session.file.reads()], [false, 0])
    assert.ok(session.drawnImages() > drawn, 'the view draws on after the refusal')
  } finally {
    before()
    session.close()
    served.restore()
  }
})

test('a session that holds no volume runs its frames and never loads their code', async () => {
  const points: string[] = []
  const served = servedVolumes(points)
  served.open()
  const session = volumesSession([])
  try {
    await session.backend.prepare()
    await draw(session.backend, 3)
    assert.equal(served.tries(), 0, 'its family never loaded')
    assert.equal(served.demand.arrived, false)
    assert.deepEqual([points.length, session.viewHeld(), session.file.reads()], [0, false, 0])
  } finally {
    session.close()
    served.restore()
  }
})
