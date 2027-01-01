// The density volumes' code arriving in a session (`frame/slots/run.ts`, `askPassSlots`), its
// family served by the test behind a gate: a session whose store holds a volume from its opening ends
// its preparation once the code arrived, its first image calling it at each of its points; a volume
// declared later is drawn without, no frame held, a page's read waiting for the code and reading it
// drawn; a code refused keeps the view drawing, the refusal told once per round; a session that holds
// no volume runs its frames and never loads it. What waits is read on the compile ledger of the
// session's own handle of the device (`claimGpuDevice`), the one its frame gate reads.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  draw,
  drawnNeverLoading,
  refusedFamily,
  servedRun,
} from '../../frame/slots/passSlot.fixture.ts'
import {
  preparedOnArrival,
  refusedDrawingOn,
  wantedLater,
} from '../../frame/slots/slotArrival.fixture.ts'
import type { ClusterManifest } from '../../../../sdk-core/src/contracts/geometry.ts'
import { unmetered } from '../../geometry/cluster/byteMeter.ts'
import { sparseVolumesReader } from './file/engine.ts'
import { IMAGE_POINTS, SMOKE, servedVolumes, volumesSession } from './session.fixture.ts'

/** The name the volumes' code is tracked under on the compile ledger (`run.ts`, `CODE_LABELS`). */
const CODE = 'volumes code'

test('a session that holds a volume ends its preparation once their code arrived, and calls it from its first image', async () => {
  const points: string[] = []
  const served = servedVolumes(points)
  const session = volumesSession()
  await servedRun(served, session, async () => {
    await preparedOnArrival(session, served, CODE, () =>
      assert.deepEqual(points, [], 'nothing called before it arrived'),
    )
    await draw(session.backend, 1)
    assert.deepEqual(
      points.slice(0, 3),
      IMAGE_POINTS,
      "the first image calls it at each point, in the frame's order",
    )
    assert.equal(points.length % 3, 0, 'every image at each of its points')
    assert.equal(session.viewHeld(), true, 'the view holds its volumes')
    assert.equal(session.file.reads(), 1, 'their file asked once')
  })
})

test('a volume declared later is drawn without its code, never held, and a read waits for its code and reads it drawn', async () => {
  const points: string[] = []
  const served = servedVolumes(points)
  // No volume: the preparation ends with no code asked.
  const session = volumesSession([])
  let drawn = 0
  await servedRun(served, session, async () => {
    // Rendered, never flushed: a page's read waits for the code a view wants.
    await wantedLater(
      session,
      served,
      CODE,
      () => {
        session.store.add(SMOKE)
        drawn = session.drawnImages()
      },
      () =>
        assert.deepEqual(
          [points.length, session.viewHeld()],
          [0, false],
          'drawn without it meanwhile',
        ),
    )
    assert.ok(session.drawnImages() > drawn, 'the images went on')
    await draw(session.backend, 3)
    assert.deepEqual(points.slice(0, 3), IMAGE_POINTS, 'called once its code arrived')
    assert.equal(session.viewHeld(), true)
  })
})

test('a code refused keeps the view drawing without it, told once per round, no round asked in its pause', async () => {
  const served = refusedFamily('volumes')
  const session = volumesSession([])
  // The first frame that wants the code asks its first round, refused whole.
  await servedRun(served, session, () =>
    refusedDrawingOn(
      session,
      served,
      CODE,
      () => session.store.add(SMOKE),
      () => assert.deepEqual([session.viewHeld(), session.file.reads()], [false, 0]),
    ),
  )
})

test('a session that holds no volume runs its frames and never loads their code', async () => {
  const points: string[] = []
  const served = servedVolumes(points)
  const session = volumesSession([])
  await drawnNeverLoading(served, session, () =>
    assert.deepEqual([points.length, session.viewHeld(), session.file.reads()], [0, false, 0]),
  )
})

test('a volume of a cache that joins the open session has its file read from the next image', async (t) => {
  const fetched = t.mock.method(globalThis, 'fetch', () => new Promise<never>(() => {}))
  const session = volumesSession()
  const base = 'https://cache.test/ground/'
  const { context } = session.rt
  context.sparseVolumesFile = sparseVolumesReader(
    { metadata: {} as ClusterManifest, base },
    undefined,
    unmetered,
  )
  const served = servedVolumes([])
  const section = { version: 1, file: 'sparseVolumes.bin', bytes: 4, volumes: [] }
  const files = { 'sparseVolumes.bin': { bytes: 4, sha256: '' } }
  const metadata = { sparseVolumes: section, files } as unknown as ClusterManifest
  await servedRun(served, session, async () => {
    // Not wanted by the ground alone, though a volume is declared: neither its code nor a file asked.
    await wantedLater(
      session,
      served,
      CODE,
      () =>
        session.backend.followMeshFiles!([
          { metadata, base: 'https://cache.test/smoke/', offset: 0 },
        ]),
      () => assert.equal(fetched.mock.callCount(), 0),
    )
    await draw(session.backend, 3)
    const urls = fetched.mock.calls.map(({ arguments: [url] }) => String(url))
    assert.deepEqual(urls, ['https://cache.test/smoke/sparseVolumes.bin'])
  })
})
