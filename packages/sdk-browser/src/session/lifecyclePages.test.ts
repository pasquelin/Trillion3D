import test from 'node:test'
import assert from 'node:assert/strict'
import type { JobProgress } from '../../../sdk-core/src/runtime/jobs/jobs.ts'
import { sha256Hex } from '../geometry/streaming/sha256Hex.ts'
import { createPageStreamer } from '../geometry/streaming/pageStreamer.ts'
import { createPageCache } from '../geometry/streaming/pageCache.ts'
import * as G from '../scene/host/graph/graph.fixture.ts'
import { createExplorerLifecycle } from './lifecycle.ts'
import { createPageBarrier } from './pageBarrier.ts'
import { activityWaits, silentFetch } from '../geometry/cluster/activityWatch.fixture.ts'
import { QUICK_TRIES } from '../geometry/cluster/readBackoff.ts'
import type { EngineError } from '../../../sdk-core/src/contracts/cache.ts'

type Session = Parameters<typeof createExplorerLifecycle>[0]
type Inputs = Parameters<typeof createExplorerLifecycle>[1]

/** A session whose engine lacks `missing` until they are handed to it, and whose view pins
 *  `pinned` besides, over a real streamer of three verified pages that holds `resident` already. */
async function lackingPages(missing: string[], pinned: string[] = [], resident = pinned) {
  const bytes = new Uint8Array([1, 0, 0, 0])
  const sha256 = await sha256Hex(bytes.buffer)
  globalThis.fetch = async () => new Response(bytes, { status: 200 })
  const pages = ['a.bin', 'b.bin', 'c.bin'].map((url) => ({ url, bytes: 4, sha256 }))
  const streamer = createPageStreamer(pages, 'http://cache/', { cache: createPageCache() })
  await streamer.request(resident, { signal: streamer.signal })
  const accepted: string[] = []
  const backend = {
    render() {},
    pendingUrls: () => missing.filter((url) => !accepted.includes(url)),
    // The view's pins, a fresh table each read: the streamer takes the whole membership.
    retainedRanks: () => {
      const urls = [...pinned, ...missing]
      const held = Int32Array.from(urls.keys())
      const none = new Int32Array(0)
      const count = urls.length
      return {
        urls,
        entered: held,
        enteredCount: count,
        exited: none,
        exitedCount: 0,
        held,
        heldCount: count,
      }
    },
    acceptPage: (url: string) => void accepted.push(url),
    syncResident() {},
    // Every engine reads its cut back in a flush; this one reads no page there itself.
    flush: async () => {},
  }
  const inputs = {
    check() {},
    state: {},
    streamer,
    // No scene read in flight (`createExplorerStreaming`): the wait goes straight to the pages.
    streaming: { pending: () => undefined },
    engine: backend,
    camera: G.perspectiveCamera(),
    barrier: createPageBarrier(),
  } as unknown as Inputs
  const session = { scope: 'slice' } as unknown as Session
  return { lifecycle: createExplorerLifecycle(session, inputs), accepted, streamer, backend }
}

test('awaitPages reports each page the view lacked as it lands, then completed === total', async () => {
  const { lifecycle, accepted, streamer } = await lackingPages(['a.bin', 'b.bin'])
  const heard: JobProgress[] = []
  await lifecycle.awaitPages({ image: false, onProgress: (event) => heard.push(event) })
  assert.deepEqual(accepted.sort(), ['a.bin', 'b.bin'])
  assert.ok(heard.every((event) => event.phase === 'pages'))
  assert.deepEqual(
    heard.map(({ completed, total }) => [completed, total]),
    [
      [0, 2],
      [1, 2],
      [2, 2],
    ],
  )
  streamer.dispose()
})

test('awaitPages counts the pages the streamer reads: once each, only those it holds', async () => {
  const { lifecycle, streamer } = await lackingPages(['a.bin', 'a.bin', 'unknown.bin', 'b.bin'])
  const heard: JobProgress[] = []
  await lifecycle.awaitPages({ onProgress: (event) => heard.push(event) })
  assert.deepEqual(
    heard.map(({ completed, total }) => [completed, total]),
    [
      [0, 2],
      [1, 2],
      [2, 2],
    ],
    'the total is what the streamer requests, reached without a jump',
  )
  streamer.dispose()
})

test('awaitPages with every page resident still closes its count', async () => {
  const { lifecycle, streamer } = await lackingPages([])
  const heard: JobProgress[] = []
  await lifecycle.awaitPages({ onProgress: (event) => heard.push(event) })
  assert.deepEqual(
    heard.map(({ phase, completed, total }) => [phase, completed, total]),
    [['pages', 0, 0]],
  )
  streamer.dispose()
})

const held = [
  // Frames drawn before the wait may have read every page but one: never 0 of 0 on a drawn view.
  {
    name: 'counts the pages the view already holds',
    resident: ['a.bin', 'c.bin'],
    heard: [
      [2, 3],
      [3, 3],
    ],
  },
  // Past the page budget a view pins pages it draws through an ancestor and never reads.
  {
    name: 'leaves out a page the view pins but no one reads',
    resident: ['a.bin'],
    heard: [
      [1, 2],
      [2, 2],
    ],
  },
]
for (const { name, resident, heard: counts } of held)
  test(`awaitPages ${name}`, async () => {
    const { lifecycle, streamer } = await lackingPages(['b.bin'], ['a.bin', 'c.bin'], resident)
    const heard: JobProgress[] = []
    await lifecycle.awaitPages({ onProgress: (event) => heard.push(event) })
    assert.deepEqual(
      heard.map(({ completed, total }) => [completed, total]),
      counts,
    )
    streamer.dispose()
  })

// The WebGPU residency reads the pages of its first cut itself, inside its flush, through the
// streamer: the host lacks none of them after it, yet they are the first pages the view waits on.
test('awaitPages hears the pages a backend reads itself while it flushes, as they land', async () => {
  const { lifecycle, streamer, backend } = await lackingPages([])
  const heard: number[][] = []
  let flushed = false
  Object.assign(backend, {
    flush: async () => {
      if (flushed) return
      flushed = true
      await Promise.all(
        ['a.bin', 'b.bin', 'a.bin'].map((url) => streamer.readBytes(url, streamer.signal)),
      )
      assert.deepEqual(heard.at(-1), [2, 2], 'heard while the flush runs')
    },
  })
  await lifecycle.awaitPages({
    onProgress: ({ completed, total }) => heard.push([completed!, total!]),
  })
  assert.deepEqual(heard, [
    [0, 2],
    [1, 2],
    [2, 2],
  ])
  streamer.dispose()
})

test('awaitPages counts a held page once when a backend reads it again after the cut', async () => {
  const { lifecycle, streamer, backend } = await lackingPages([], ['c.bin'])
  const heard: number[][] = []
  let flushes = 0
  Object.assign(backend, {
    flush: async () => {
      if (++flushes === 2) await streamer.readBytes('c.bin', streamer.signal)
    },
  })
  await lifecycle.awaitPages({
    onProgress: ({ completed, total }) => heard.push([completed!, total!]),
  })
  assert.deepEqual(heard.at(-1), [1, 1])
  streamer.dispose()
})

// A page whose server answers nothing — a cache behind a server that keeps the request open — is a
// cause that may pass: each request is given up after the loader's wait and asked again, its quick
// tries spent the page waits and is asked again later, and the wait goes on: never refused for it.
test('awaitPages keeps waiting while its server never answers: the network never refuses it', async (t) => {
  const { lifecycle, streamer } = await lackingPages(['b.bin'])
  t.after(() => streamer.dispose())
  const time = activityWaits(t)
  t.mock.method(Math, 'random', () => 0) // no wait between the quick tries
  const fetched = t.mock.method(globalThis, 'fetch', silentFetch)
  let error: unknown
  void lifecycle.awaitPages({ image: false }).catch((failed) => (error = failed))
  for (let request = 0; request < QUICK_TRIES + 2; request++) {
    await new Promise((wake) => setTimeout(wake, 5))
    await time.elapse()
  }
  assert.equal(fetched.mock.callCount(), QUICK_TRIES, 'its quick tries, then it waits its turn')
  assert.deepEqual(
    [error, streamer.failed('b.bin'), streamer.loading('b.bin')],
    [undefined, false, true],
  )
})

test('awaitPages ends refused, the page named, when its server does not hold it (404)', async (t) => {
  const { lifecycle, streamer } = await lackingPages(['b.bin'])
  t.after(() => streamer.dispose())
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }))
  const error = await lifecycle.awaitPages({ image: false }).catch((failed: unknown) => failed)
  const { code, message, details } = error as EngineError
  assert.equal(code, 'PAGE_STREAM_FAILED')
  assert.deepEqual(details, { key: 'b.bin', attempts: 4 }, 'its first try and its three again')
  assert.match(message, /b\.bin after 4 attempts: .*HTTP 404/)
})

test('a disposed session stops its page reads with a reason, never "aborted without reason"', () => {
  const controller = new AbortController()
  const stub = { dispose() {} }
  const inputs = {
    ...{ check() {}, state: {}, profiler: stub, ownedControls: [] },
    ...{ streamer: stub, engine: { id: 'stub', dispose() {} }, source: undefined },
    streaming: {
      stop: () => controller.abort(new DOMException('The session closed', 'AbortError')),
    },
  } as unknown as Inputs
  const channel = { flushSync() {}, close() {} }
  const session = { scope: 'slice', diagnosticChannel: channel, diagnose() {}, options: {} }
  createExplorerLifecycle(session as unknown as Session, inputs).dispose()
  assert.equal(controller.signal.aborted, true)
  const reason = controller.signal.reason as DOMException
  assert.deepEqual([reason.name, reason.message], ['AbortError', 'The session closed'])
})
