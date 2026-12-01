// A page whose origin alone cannot be reached — its gate closed while another origin answers: a dead
// server, CORS — is no wait on the network: after three failures in a row, the network up, its
// askers are refused with words that say so (`awaitPages` with them), and said again; its key is
// never given up: it waits and is asked again for the next asker.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createPageStreamer } from './pageStreamer.ts'
import { createPageCache } from './pageCache.ts'
import { checked } from '../cluster/checked.ts'

test('a page whose origin alone is cut off refuses its askers, named, after three failures, and is asked again', async (t) => {
  const clock = { now: 0 }
  t.mock.method(performance, 'now', () => clock.now)
  t.mock.method(Math, 'random', () => 0)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const sent: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    sent.push(String(url))
    if (String(url).startsWith('http://cache/')) throw new TypeError('Failed to fetch')
    return new Response('ok')
  })
  const said: string[] = []
  const pages = [{ url: 'a.bin', bytes: 4, sha256: '' }]
  const streamer = createPageStreamer(pages, 'http://cache/', {
    cache: createPageCache(),
    onStalled: ({ cause }) => void said.push(String(cause)),
  })
  t.after(() => streamer.dispose())
  let error: unknown
  void streamer.request(['a.bin'], { signal: streamer.signal }).catch((failed) => (error = failed))
  const step = async (ms: number) => {
    for (const end = clock.now + ms; clock.now < end;) {
      clock.now += 50
      t.mock.timers.tick(50)
      for (let turn = 0; turn < 8; turn++) await new Promise(setImmediate)
    }
  }
  await step(500) // a burst: its origin's gate closed
  await checked('http://other/x.json') // another origin answers: the network is up
  await step(70_000)
  assert.match(
    String(error),
    /PAGE_STREAM_FAILED: a\.bin .*cannot reach http:\/\/cache: network or CORS/,
  )
  assert.equal(said.length, 2, 'said at its first failure, then cut off')
  assert.match(said[1], /cannot reach http:\/\/cache: network or CORS/)
  assert.deepEqual(
    [streamer.failed('a.bin'), streamer.stats().failed],
    [false, 1],
    'never given up',
  )
  let again = false
  void streamer
    .request(['a.bin'], { signal: streamer.signal })
    .finally(() => (again = true))
    .catch(() => {})
  await step(1_000)
  assert.deepEqual([again, streamer.loading('a.bin')], [false, true], 'the next asker waits on')
})
