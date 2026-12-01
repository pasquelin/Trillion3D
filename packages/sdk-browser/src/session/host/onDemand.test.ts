import test from 'node:test'
import assert from 'node:assert/strict'
import type { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { RETRY_AFTER_CAP_MS } from '../../geometry/cluster/retryCap.ts'
import { stillClock } from '../../frame/slots/censusHold.fixture.ts'
import { onDemand } from './onDemand.ts'
import { link } from '../../geometry/cluster/connectivity.ts'

test('a module on demand is imported once, on the first read, and read once it has arrived', async () => {
  let imports = 0
  const code = onDemand(
    'particles',
    async () => (imports++, { name: 'particles' }),
    () => {},
  )
  await code.settled()
  assert.equal(imports, 0, 'nothing read, nothing imported')
  assert.equal(code.held(), undefined, 'held: none before it arrived')
  await code.settled()
  assert.equal(imports, 0, 'what is held read, nothing imported')
  assert.equal(code.get(), undefined, 'asked, it is on its way')
  assert.equal(code.arrived, false)
  await code.settled()
  assert.deepEqual([code.get(), code.arrived, imports], [{ name: 'particles' }, true, 1])
  assert.deepEqual(code.held(), { name: 'particles' }, 'arrived, held')
  assert.deepEqual(await code.load(), { name: 'particles' })
  assert.equal(imports, 1)
})

test('an import that fails once is tried again, as the HTTP loader asks a file again', async () => {
  let imports = 0
  const told: EngineError[] = []
  const code = onDemand(
    'effects',
    async () => {
      if (++imports === 1) throw new TypeError('Failed to fetch dynamically imported module')
      return { name: 'effects' }
    },
    (error) => told.push(error),
  )
  assert.deepEqual(await code.load(), { name: 'effects' })
  assert.deepEqual([imports, code.arrived, told], [2, true, []])
})

test('an import that always fails is FAMILY_LOAD_FAILED naming its family, asked again later', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let imports = 0
  const told: EngineError[] = []
  const code = onDemand(
    'guides',
    () => (imports++, Promise.reject(new Error('CHUNK_MISSING'))),
    (error) => told.push(error),
  )
  await assert.rejects(code.load(), /T3D-E090 FAMILY_LOAD_FAILED: the guides family.*CHUNK_MISSING/)
  assert.deepEqual([imports, told.length, code.arrived], [2, 1, false], 'two attempts, told once')
  assert.deepEqual(
    [told[0].code, told[0].details.family, told[0].details.attempts],
    ['FAMILY_LOAD_FAILED', 'guides', 2],
  )
  // Not refused for good: the next ask starts a new round once the HTTP loader's longest wait
  // has passed.
  assert.equal(code.get(), undefined)
  const round = code.settled()
  await Promise.resolve()
  assert.equal(imports, 2, 'not before the wait')
  t.mock.timers.tick(RETRY_AFTER_CAP_MS)
  await round
  assert.deepEqual([imports, told.length], [4, 2])
})

test('a holder waiting for a module is told once, at the round that brings it, and the wait starts no import', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let imports = 0
  const code = onDemand(
    'ambient occlusion',
    async () => {
      if (++imports <= 2) throw new Error('CHUNK_MISSING')
      return { name: 'ambient occlusion' }
    },
    () => {},
  )
  const holder = { told: [] as unknown[] }
  const tell = (held: typeof holder, module: unknown) => void held.told.push(module)
  code.waitArrival(holder, tell)
  await Promise.resolve()
  assert.equal(imports, 0, 'waiting for its arrival imports nothing')
  // The first round refused whole: the holder still waits.
  code.get()
  await code.settled()
  assert.deepEqual([imports, holder.told.length], [2, 0])
  // The next round, after the wait, brings it: told once.
  code.get()
  const round = code.settled()
  t.mock.timers.tick(RETRY_AFTER_CAP_MS)
  await round
  assert.deepEqual(holder.told, [{ name: 'ambient occlusion' }])
  // Asked once it arrived: told at once.
  const late = { told: [] as unknown[] }
  code.waitArrival(late, tell)
  assert.deepEqual(late.told, [{ name: 'ambient occlusion' }])
  assert.equal(holder.told.length, 1, 'a holder told once')
})

test('a refused round’s pause ends on the engine’s clock: a timer that fires before it passed tells no holder, set again for what is left', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const before = stillClock(1000)
  try {
    const code = onDemand(
      'decals',
      () => Promise.reject(new Error('CHUNK_MISSING')),
      () => {},
    )
    const holder = { paused: 0 }
    code.waitArrival(
      holder,
      () => {},
      (held) => void held.paused++,
    )
    code.get()
    await code.settled()
    t.mock.timers.tick(RETRY_AFTER_CAP_MS)
    assert.deepEqual(
      [holder.paused, code.resting()],
      [0, true],
      'the clock within the pause: not told',
    )
    const after = stillClock(1000 + RETRY_AFTER_CAP_MS)
    try {
      assert.equal(code.resting(), false)
      t.mock.timers.tick(RETRY_AFTER_CAP_MS)
      assert.equal(holder.paused, 1, 'told once the clock passed it')
    } finally {
      after()
    }
  } finally {
    before()
  }
})

test('an import waits while the gate of its chunks’ origin is closed, never its probe: the gate’s own opens it', async (t) => {
  const clock = { now: 0 }
  t.mock.method(performance, 'now', () => clock.now)
  t.mock.method(Math, 'random', () => 0)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const probes = t.mock.method(globalThis, 'fetch', async () => new Response(null))
  const origin = new URL(import.meta.url).origin // the chunks lie beside the loader
  // Three addresses failed at once, a burst: closed 375 ms.
  ;['a', 'b', 'c'].forEach((name) => link.failed(origin, `${origin}/${name}.js`))
  let imports = 0
  const code = onDemand(
    'stats',
    async () => (imports++, { name: 'stats' }),
    () => {},
  )
  void code.get()
  await new Promise(setImmediate)
  assert.equal(imports, 0, 'no import while the network is waited for')
  clock.now = 375
  t.mock.timers.tick(375)
  await code.settled()
  const [url, init] = probes.mock.calls[0].arguments as [string, RequestInit]
  assert.deepEqual(
    [url, init.method],
    [`${origin}/a.js`, 'GET'],
    'the gate probed what failed first',
  )
  assert.deepEqual([imports, code.arrived, link.waits()], [1, true, undefined], 'then it went')
})
