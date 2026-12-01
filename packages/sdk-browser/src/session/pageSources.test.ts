// The scene a session draws is read through the queue the session opened first: what it streams is
// catalogued and bound there.
import test from 'node:test'
import assert from 'node:assert/strict'
import { eventually } from '../geometry/streaming/eventually.fixture.ts'
import type { PageQueue, StreamPage } from '../geometry/streaming/types.ts'
import { openExplorerPageSources, openingKeeps, sceneThrough } from './pageSources.ts'
import { streamFailed } from '../scene/drive/streaming.ts'
import { createDiagnosticChannel } from '../diagnostic/events/channel.ts'
import type { ClusterManifest } from '../../../sdk-core/src/contracts/geometry.ts'
import type { Engine } from './engine/types.ts'
import type { MeasuredWorldOptions } from './options.ts'
import { binaryOf, modelOpened, served } from '../geometry/hlod/worldRoots.fixture.ts'
import { worldPages } from '../geometry/hlod/worldRuns.ts'
import { appendAll } from '../../../math/src/sequence/lists.ts'

/** A queue that records what it is told. */
function queue() {
  const told = { admitted: [] as string[] }
  const port: PageQueue = {
    admit: (pages: readonly StreamPage[]) =>
      void appendAll(
        told.admitted,
        pages.map((p) => p.url),
      ),
    forget() {},
    pin() {},
    unpin() {},
    readBytes: async () => new Uint8Array(),
    readRange: async () => new ArrayBuffer(0),
    signal: new AbortController().signal,
  }
  return { port, told }
}

test("a scene read catalogues its partitions' pages and binds its world roots", async (t) => {
  const { port, told } = queue()
  const page = { url: 'scene-page.json', bytes: 1, sha256: '' }
  // A world's model: its roots opened by its load, before any session.
  const roots = (await modelOpened(served(t).manifest))!
  const scene = { partitions: [{ pages: [page] }], worldRoots: [roots] }
  assert.equal(await sceneThrough(port, undefined, async () => scene as never), scene)
  const pages = worldPages(roots.table, binaryOf(roots.table)).map(({ url }) => url)
  assert.deepEqual(
    told.admitted,
    ['scene-page.json', ...pages],
    'its bundles and pages join the queue',
  )
})

test('a page read that keeps failing by a cause that may pass reaches the host once, at its first failure, never given up nor once a try', async (t) => {
  const clock = { now: 0 }
  t.mock.method(performance, 'now', () => clock.now)
  t.mock.method(Math, 'random', () => 0) // no wait between the loader's quick tries
  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 503 }))
  const page = { url: 'a.bin', id: 0, bytes: 4, sha256: '' }
  const metadata = { primitives: [{ pages: [page] }] } as unknown as ClusterManifest
  const told: [string, number, boolean][] = []
  const opening = openExplorerPageSources(
    metadata,
    {} as MeasuredWorldOptions,
    'http://cache/',
    undefined,
    () => undefined,
    createDiagnosticChannel(undefined),
    () => {},
    (detail, failedPages, givenUp) => void told.push([detail, failedPages, givenUp]),
  )
  const { streamer } = await opening.sources
  t.after(() => streamer.dispose())
  void streamer.request(['a.bin'], { signal: streamer.signal }).catch(() => {})
  // Each step's read settled before the clock moves on — its quick waits of 0 run out —: failed and
  // waiting, however slow the machine.
  const idle = () => (
    t.mock.timers.tick(0),
    streamer.stats().loading === 0 && streamer.stats().queued === 0
  )
  for (await eventually(idle); clock.now <= 2_000; clock.now += 250) {
    t.mock.timers.tick(250)
    await eventually(idle)
  }
  assert.equal(told.length, 1, 'said once, at its first failure, not once a try')
  assert.match(told[0][0], /a\.bin: .*HTTP 503/)
  assert.deepEqual(told[0].slice(1), [1, false], 'one page stalled, waiting: never given up')
})

// Load at best: a page given up leaves its geometry out — a root page dropped from what the opening
// waits for (`../frame/loop/bootstrap.ts`) — and the session draws the rest: never fatal.
test('a page read is degraded at its first failure and given up, cover resident or not: never fatal', () => {
  const events: { type: string; code?: string }[] = []
  const said: Record<string, unknown>[] = []
  const session = {
    scope: 'slice',
    emit: (event: never) => void events.push(event),
    diagnose: (_phase: string, _message: string, context: Record<string, unknown>) =>
      void said.push(context),
  }
  // Its first failure is asked again at once and may pass: nothing is lost yet, cover or not.
  streamFailed(session as never, undefined, { failedPages: 1, givenUp: false }, 'a.bin: HTTP 503')
  streamFailed(session as never, undefined, { failedPages: 1, givenUp: true }, 'a.bin: HTTP 503')
  const covered = { metrics: () => ({ coverageReady: true }) } as unknown as Engine
  streamFailed(session as never, covered, { failedPages: 1, givenUp: true }, 'a.bin: HTTP 503')
  assert.deepEqual(
    events.map(({ type, code }) => [type, code]),
    Array(3).fill(['degraded', 'PAGE_STREAM_FAILED']),
  )
  assert.deepEqual(
    said.map(({ givenUp, coverageReady }) => [givenUp, coverageReady]),
    [
      [false, null],
      [true, null],
      [true, true],
    ],
  )
})

test('a scene that lands after its opening failed is released by its own branch, once', () => {
  const released: string[] = []
  const owned: { source?: string } = {},
    opening = new AbortController()
  const keep = openingKeeps(owned, opening.signal, (source) => void released.push(source))
  keep('first') // registered while the opening runs: its failure path releases it
  opening.abort() // the other branch failed: `failedOpening` released `owned.source`
  keep('first') // the load lands, the same source: released already
  keep('replica') // a later source nobody holds
  keep('replica')
  assert.deepEqual(released, ['replica'], 'what landed late, released once')
})
