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
import { heldLevelsOf, type LevelFailed } from './heldLevels.ts'
import {
  createTextureLevelReader,
  type TextureLevelAddress,
  type TextureLevelReader,
  type TextureLevelRequest,
} from './levelReader.ts'
import { createPageCache } from '../../geometry/streaming/pageCache.ts'
import { tileRecord } from './tileRecords.ts'
import { tiledLevelFile } from './tileRecords.fixture.ts'
import { drift, handClock, turns } from '../../geometry/streaming/failures.fixture.ts'
import { QUICK_TRIES } from '../../geometry/cluster/readBackoff.ts'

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

test('a missing file (404) is asked again like any failed read, then given up', async (t) => {
  const { sent, failed, frames } = serving(t, 404)
  await frames(2_000)
  assert.equal(sent.length, 4)
  assert.equal(failed.length, 2)
})

test('a negative streamingRetryCount asks a failing level without end', async (t) => {
  const endless = serving(t, 404, undefined, undefined, () => -1)
  await endless.frames(2_000)
  assert.equal(endless.sent.length, 20)
  assert.equal(endless.failed.length, 1)
})

test('a zero streamingRetryCount gives a level up at its first failure', async (t) => {
  const none = serving(t, 404, undefined, undefined, () => 0)
  await none.frames(2_000)
  assert.equal(none.sent.length, 1)
  assert.equal(none.failed.length, 1)
})

test('a level whose bytes are not those its record implies is a failed read like any other: asked again three times, then given up', async (t) => {
  const { sent, failed, frames } = serving(t, 200, () => new Uint8Array(1))
  await frames(2_000)
  assert.deepEqual([sent.length, failed.length], [4, 2])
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

/** The side of the level files served over HTTP, and their address in a cache. */
const SIDE = 1024
const TEXTURES = { url: '../../textures/v6/{sha}/{kind}-{level}.{format}', version: 6 }
/** Level `n` of one texture, as blocks. */
const levelAt = (n: number): TextureLevelAddress => ({ ...level, level: n })
/** What a server that honours Range answers for `range` of `file`. */
const ranged = (range: string | null, file: Uint8Array<ArrayBuffer>) => {
  if (!range) return new Response(file)
  const [from, to] = range.slice(6).split('-').map(Number)
  return new Response(file.slice(from, to + 1), { status: 206 })
}

/** Held levels read by the engine's own reader over HTTP, each request answered by `answer`, the
 *  clock and its timers in the test's hands: each request sent, `level@ms`, and the failures told. */
function overHttp(
  t: TestContext,
  answer: (level: number, range: string | null, file: Uint8Array<ArrayBuffer>) => Promise<Response>,
) {
  const clock = handClock(t)
  const { file } = tiledLevelFile(SIDE, SIDE)
  const sent: string[] = [],
    failed: unknown[] = []
  t.mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    const at = Number(/-(\d+)\.bc7$/.exec(String(input))![1])
    sent.push(`${at}@${clock.now}`)
    return answer(at, new Headers(init?.headers).get('range'), file)
  })
  const base = 'https://host/cache/full/clusters.json'
  const read = createTextureLevelReader({ textures: TEXTURES, key: 'k1' }, base, createPageCache())!
  const levels = heldLevelsOf(read)
  const told: LevelFailed = (_, error) => void failed.push(error)
  return { levels, sent, failed, told, clock }
}

test('six level reads whose server names a wait give their slots back at once: another tile is read meanwhile, and they are asked again no sooner than their server said', async (t) => {
  const busy = () => new Response('', { status: 503, headers: { 'retry-after': '10' } })
  const { levels, sent, told, clock } = overHttp(t, async (at, range, file) =>
    at === 0 ? busy() : ranged(range, file),
  )
  for (let tx = 0; tx < 6; tx++) levels.read(levelAt(0), [SIDE, SIDE], told, tx, 0)
  await turns()
  levels.read(levelAt(1), [SIDE, SIDE], told, 0, 0)
  await turns()
  // Level 0's six tiles share its file's head: one request, refused, their slots given back.
  assert.deepEqual(sent, ['0@0', '1@0', '1@0'], 'the other tile read: its head, then its record')
  await drift(t, clock, 25_000, 250, () => {
    levels.read(levelAt(0), [SIDE, SIDE], told, 0, 0)
    return false
  })
  // Math.random at 0: three quarters of 30 s, above the 10 s its server asked.
  assert.deepEqual(
    sent.filter((each) => each.startsWith('0@')),
    ['0@0', '0@22500'],
  )
})

/** A server whose first request is held till `release`, then refused 503 with no wait named. */
function heldThenRefused() {
  let release = () => {}
  const gate = new Promise<void>((resolve) => (release = resolve))
  const answer = async () => {
    await gate
    return new Response('', { status: 503 })
  }
  return { answer, release: () => release() }
}

test('a level read no pass asks any more sends no request after the one in flight, its slot given back and nothing told; one asked again goes on', async (t) => {
  const seat = {}
  const server = heldThenRefused()
  const { levels, sent, failed, told, clock } = overHttp(t, server.answer)
  // Tile 0 of level 0 and of level 1, asked by the pass of frame 1.
  for (const at of [0, 1])
    levels.read(levelAt(at), [SIDE, SIDE], told, 0, 0, undefined, { frame: 1, by: seat })
  await turns()
  assert.deepEqual(sent, ['0@0', '1@0'], 'both under way')
  // The pass of frame 2 asks level 1's tile again, not level 0's: it ends, and lets level 0's go.
  levels.read(levelAt(1), [SIDE, SIDE], told, 0, 0, undefined, { frame: 2, by: seat })
  levels.drop(2, seat)
  server.release()
  await drift(t, clock, 30_000, 250)
  const of = (at: number) => sent.filter((each) => each.startsWith(`${at}@`)).length
  assert.deepEqual([of(0), of(1)], [1, QUICK_TRIES], 'the one let go asks nothing more')
  assert.equal(failed.length, 1, 'the one asked again told its failure, the one let go nothing')
  assert.equal(levels.inFlight, 0)
})
