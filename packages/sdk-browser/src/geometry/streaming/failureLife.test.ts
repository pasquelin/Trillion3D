// How long a failure is kept: while its wait runs, past its page; a key given up leaves with its
// page; a failure is remembered, its tries counting on, till its key passes or its owner lets it go;
// a cause that may pass never gives a key up, nor its object.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createPageStreamer } from './pageStreamer.ts'
import { createPageCache } from './pageCache.ts'
import { createReadFailures } from './failures.ts'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { eventually } from './eventually.fixture.ts'
import { handClock, refusing } from './failures.fixture.ts'

test('a failure outlives its page while its wait runs, then leaves; one for good leaves with it', async (t) => {
  const { streamer, sent, until, clock, settle } = refusing(t, 404, ['a.bin'], {
    'retry-after': '1',
  })
  const page = { url: 'a.bin', bytes: 4, sha256: '' }
  const leaving = new AbortController()
  void streamer.readBytes('a.bin', leaving.signal).catch(() => {})
  await settle()
  leaving.abort()
  streamer.forget(['a.bin'])
  streamer.admit([page])
  void streamer.request(['a.bin'], { signal: streamer.signal }).catch(() => {})
  await settle()
  assert.deepEqual(sent, [0], 'admitted again within its wait: it waits it out')
  await until(1_000)
  assert.deepEqual(sent, [0, 1_000], 'asked once its wait ended')
  assert.equal(clock.now, 1_000)
})

test('a key given up leaves with its page: nothing asks it any more', async (t) => {
  const { streamer } = refusing(t, 404, ['a.bin'], undefined, 0)
  await streamer.request(['a.bin'], { signal: streamer.signal }).catch(() => {})
  const counted = streamer.stats()
  assert.deepEqual([streamer.failed('a.bin'), counted.failed], [true, 1])
  streamer.forget(['a.bin'])
  assert.deepEqual([streamer.failed('a.bin'), streamer.stats().failed], [false, 0])
  assert.equal(streamer.stats(), counted, 'one record refilled at each read, none made')
})

/** A streamer whose one page's request is held till `release`, then refused 503 with no wait
 *  named, the clock in the test's hands: the requests sent, and the clock run to 60 s once
 *  released, the reads settled at each step. */
async function heldRequest(t: TestContext) {
  const clock = handClock(t) // no wait between `checked`'s quick tries
  let release = () => {}
  const gate = new Promise<void>((resolve) => (release = resolve))
  const asked = { sent: 0 }
  t.mock.method(globalThis, 'fetch', async () => {
    asked.sent++
    await gate
    return new Response('', { status: 503 })
  })
  const streamer = createPageStreamer([{ url: 'a.bin', bytes: 4, sha256: '' }], 'http://cache/', {
    cache: createPageCache(),
  })
  t.after(() => streamer.dispose())
  const run = async () => {
    release()
    for (clock.now = 0; clock.now <= 60_000; clock.now += 250) {
      t.mock.timers.tick(250)
      // Its quick waits of 0 run out as its reads settle.
      await eventually(() => (t.mock.timers.tick(0), streamer.stats().loading === 0))
    }
  }
  return { streamer, asked, run }
}

test('a page forgotten while its read transfers ends with it, failed or not: never asked again', async (t) => {
  const { streamer, asked, run } = await heldRequest(t)
  void streamer.request(['a.bin'], { signal: streamer.signal }).catch(() => {})
  await eventually(() => asked.sent === 1) // under way
  streamer.forget(['a.bin']) // its cell's page closed while the read is under way
  await run()
  // Let go: the request in flight is its last, its failure nothing waits on.
  assert.deepEqual([asked.sent, streamer.loading('a.bin'), streamer.stats().failed], [1, false, 0])
})

test('a transfer whose last asker lets go sends no request after the one in flight', async (t) => {
  const { streamer, asked, run } = await heldRequest(t)
  const leaving = new AbortController()
  const read = streamer.readBytes('a.bin', leaving.signal)
  await eventually(() => asked.sent === 1) // under way
  leaving.abort()
  await assert.rejects(read, { name: 'AbortError' })
  await run()
  assert.deepEqual([asked.sent, streamer.loading('a.bin'), streamer.stats().failed], [1, false, 0])
})

test('a failure is remembered, its tries counting on, till its key passes or its owner lets it go', (t) => {
  const clock = { now: 0 }
  t.mock.method(performance, 'now', () => clock.now)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const ended: string[] = []
  const failures = createReadFailures({ retries: () => -1, ended: (key) => ended.push(key) })
  t.after(() => failures.clear())
  const step = (ms: number) => {
    clock.now += ms
    t.mock.timers.tick(ms)
  }
  const asked = new EngineError('RESOURCE_HTTP_ERROR', 'gone', {
    ...{ url: 'a', status: 404, retryAfter: 500 },
  })
  assert.match(failures.record('a', 'busy').error.message, /after one attempt/)
  assert.deepEqual(
    [failures.blocked('a'), failures.count(), ended],
    [undefined, 0, []],
    'none held back',
  )
  const waits = failures.record('a', asked)
  assert.deepEqual([waits.again, waits.waits, waits.first], [true, true, false])
  assert.ok(failures.blocked('a'), 'held back until the wait its server asked ends')
  step(500)
  assert.deepEqual([ended, failures.blocked('a'), failures.count()], [['a'], undefined, 0])
  step(60_000) // asked again, long after: its tries are still counted
  assert.match(failures.record('a', 'busy').error.message, /after 3 attempts/)
  failures.passed('a')
  assert.match(failures.record('a', 'busy').error.message, /after one attempt/, 'passed: over')
  failures.leaves('a') // its owner lets it go
  assert.match(failures.record('a', 'busy').error.message, /after one attempt/, 'let go: over')
})

test('a key is given up past its tries, and its object with it, whatever the cause that would fail again', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const failures = createReadFailures({ retries: () => 1, objectOf: () => 7 })
  t.after(() => failures.clear())
  assert.deepEqual(
    [failures.record('a', 'busy').again, failures.record('a', 'busy').again],
    [true, false],
  )
  assert.equal(failures.blocked('b')?.state, 'refused', 'another key of its object is refused too')
  assert.equal(createReadFailures({}).record('a', 'busy').again, true, 'no count: the default')
})

test('a cause that may pass never gives a key up, nor its object: it waits, longer each time', (t) => {
  const clock = handClock(t)
  const failures = createReadFailures({ retries: () => 0, objectOf: () => 7 })
  t.after(() => failures.clear())
  const down = new EngineError('RESOURCE_HTTP_ERROR', 'down', { url: 'a', status: null })
  const waits: number[] = []
  for (let failure = 0; failure < 5; failure++) {
    const { again, waits: held } = failures.record('a', down)
    assert.deepEqual([again, held, failures.blocked('a')?.state], [true, true, 'waiting'])
    let waited = 0
    while (failures.blocked('a')) {
      clock.now += 500
      waited += 500
      t.mock.timers.tick(500)
    }
    waits.push(waited)
  }
  assert.deepEqual(
    waits,
    [22_500, 45_000, 90_000, 90_000, 90_000],
    '30 s doubling, spread under 2 min',
  )
  assert.equal(failures.blocked('b'), undefined, 'its object stays: another key is read')
})
