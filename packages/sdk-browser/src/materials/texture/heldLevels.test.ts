// What a held-level read fetched and failed is asked again by the one failure policy
// (`geometry/streaming/failures.ts`). By a cause that would fail again — a 404, a 403, bytes that
// are not its record's —: at once, by the next frame that wants the tile, or after the wait its
// server asked, however many frames want it; `streamingRetryCount` times (3 by default, a negative
// count without end), then the level is given up and never asked again. By a cause that may pass —
// a 5xx, the network —: never given up, asked again after a long wait. The first failure of a row
// and the giving up are reported. A block level's records fail apart: one good tile never clears
// another's wait.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { heldLevelsOf } from './heldLevels.ts'
import type { TextureLevelAddress, TextureLevelReader, TextureLevelRequest } from './levelReader.ts'
import { createPageCache } from '../../geometry/streaming/pageCache.ts'
import { tileRecord } from './tileRecords.ts'
import { handClock } from '../../geometry/streaming/failures.fixture.ts'

const level: TextureLevelAddress = { sha256: 'e'.repeat(64), atlas: 0, level: 0, format: 'bc7' }
/** A server's refusal with HTTP `status`. */
const refusal = (status: number, retryAfter?: number) =>
  new EngineError('RESOURCE_HTTP_ERROR', `level: HTTP ${status}`, {
    ...{ url: 'level', status },
    ...(retryAfter && { retryAfter }),
  })

/** Held levels over a server answering each record `answer` gives it — refusing with HTTP
 *  `status` by default —, the clock and its timers in the test's hands: when each read was sent,
 *  and the failures reported. */
function serving(
  t: TestContext,
  status: number,
  answer = (_: TextureLevelRequest): Uint8Array => {
    throw refusal(status, retryAfter)
  },
  retryAfter?: number,
  retries?: () => number,
) {
  const clock = handClock(t)
  const sent: number[] = [],
    failed: unknown[] = []
  const read = async (request: TextureLevelRequest) => {
    sent.push(clock.now)
    return answer(request)
  }
  const reader = Object.assign(read, {
    store: createPageCache(),
    key: 'k1',
    retries,
  }) as TextureLevelReader
  const levels = heldLevelsOf(reader)
  /** A frame every 100 ms for `ms`, each asking the tiles `tiles`, their reads settled. */
  const frames = async (ms: number, tiles: [number, number][] = [[0, 0]]) => {
    for (const end = clock.now + ms; clock.now < end;) {
      for (const [tx, ty] of tiles)
        levels.read(level, [256, 256], (_, error) => failed.push(error), tx, ty)
      await levels.settled()
      clock.now += 100
      t.mock.timers.tick(100)
    }
  }
  return { sent, failed, frames }
}

test('a level failed by a cause that would fail again is asked again by the next frame that wants it, with no wait, the first failure of a row reported', async (t) => {
  const { sent, failed, frames } = serving(t, 404)
  await frames(300)
  assert.deepEqual(sent.slice(0, 3), [0, 100, 200], 'at once, one request a frame at most')
  assert.equal(failed.length, 1, 'said once, not once a frame')
})

test('a level the server keeps refusing (403) is asked again three times, then given up: no request after, said at its first failure and at its end', async (t) => {
  const { sent, failed, frames } = serving(t, 403)
  await frames(2_000)
  assert.deepEqual(sent, [0, 100, 200, 300], 'the request and its three retries')
  assert.equal(failed.length, 2)
})

/** Failed reads counted over two seconds of frames: each case's level served as `served` serves
 *  it, and the requests sent and the failures said. */
const COUNTED: [string, (t: TestContext) => ReturnType<typeof serving>, number, number][] = [
  [
    'a missing file (404) is asked again like any failed read, then given up',
    (t) => serving(t, 404),
    4,
    2,
  ],
  [
    'a negative streamingRetryCount asks a failing level without end',
    (t) => serving(t, 404, undefined, undefined, () => -1),
    20,
    1,
  ],
  [
    'a zero streamingRetryCount gives a level up at its first failure',
    (t) => serving(t, 404, undefined, undefined, () => 0),
    1,
    1,
  ],
  [
    'a level whose bytes are not those its record implies is a failed read like any other: asked again three times, then given up',
    (t) => serving(t, 200, () => new Uint8Array(1)),
    4,
    2,
  ],
]
for (const [name, served, requests, said] of COUNTED)
  test(name, async (t) => {
    const { sent, failed, frames } = served(t)
    await frames(2_000)
    assert.deepEqual([sent.length, failed.length], [requests, said])
  })

test('a level failed by a cause that may pass (503) is never given up: asked again after 30 s, then 60 s, said once', async (t) => {
  const { sent, failed, frames } = serving(t, 503, undefined, undefined, () => 0)
  await frames(70_000)
  assert.deepEqual(sent, [0, 22_500, 67_500], 'spread, three quarters of each step here')
  assert.equal(failed.length, 1, 'said at its first failure, never given up')
})

test('a level whose server asks a wait (Retry-After) longer than its own is not asked before it', async (t) => {
  const { sent, frames } = serving(t, 503, undefined, 40_000)
  await frames(45_000)
  assert.deepEqual(sent, [0, 40_000], 'asked again once the server said')
})

test("one tile's record landing leaves another failing record's wait running", async (t) => {
  const good = tileRecord(256, 256, 1, 0)
  const { sent, frames } = serving(t, 503, (request) => {
    if (request.tx !== 1 || request.ty !== 0) throw refusal(503)
    return new Uint8Array(good.bytes)
  })
  await frames(23_000, [
    [0, 0],
    [1, 0],
  ])
  assert.deepEqual(
    sent,
    [0, 0, 22_500],
    'the failing record waits its own turn, the good one lands',
  )
})
