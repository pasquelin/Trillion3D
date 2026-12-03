import test from 'node:test'
import assert from 'node:assert/strict'
import type { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { RETRY_AFTER_CAP_MS } from '../../geometry/cluster/retryCap.ts'
import { stillClock } from '../../frame/slots/censusHold.fixture.ts'
import { onDemand } from './onDemand.ts'
import { link } from '../../geometry/cluster/connectivity.ts'
import { handClock } from '../../geometry/streaming/failures.fixture.ts'
import { outcome, platform, server, violation } from '../../geometry/cluster/checked.fixture.ts'
import { forgetPolicy } from '../../geometry/cluster/policyRefusals.ts'

/** A chunk's import failing as a browser's fetch of it does: a `TypeError` naming its address. */
const fetchFailed = (url: string) =>
  new TypeError(`Failed to fetch dynamically imported module: ${url}`)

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

test('an import that fails once while its origin answers goes again at once, as a read does', async (t) => {
  const url = 'https://blip.example/dist/trillion3d-effectCode-X.js'
  const { run, probes } = server(t, [200])
  let imports = 0
  const told: EngineError[] = []
  const code = onDemand(
    'effects',
    async () => {
      if (++imports === 1) throw fetchFailed(url)
      return { name: 'effects' }
    },
    (error) => told.push(error),
  )
  const loaded = outcome(code.load())
  await run(1_000, () => loaded.done)
  assert.deepEqual(loaded.value, { name: 'effects' })
  assert.deepEqual(
    [imports, code.arrived, told, probes.length],
    [2, true, [], 2],
    'its address and its origin probed together',
  )
})

test('a chunk the network fails waits at its origin’s gate, the world told, and goes once the gate’s probe answers', async (t) => {
  const url = 'https://down.example/dist/trillion3d-explorer-X.js'
  const { run, reachable } = server(t, [200])
  reachable.now = false
  let imports = 0
  const told: EngineError[] = []
  const code = onDemand(
    'session',
    async () => {
      if (reachable.now === false) throw (imports++, fetchFailed(url))
      return (imports++, { name: 'session' })
    },
    (error) => told.push(error),
  )
  const loaded = outcome(code.load())
  await run(5_000)
  assert.equal(loaded.done, false, 'neither refused nor tried by count: it waits')
  assert.equal(link.waits(), 'down.example', 'world.loading says the network')
  assert.equal(imports, 1, 'no import while the gate is closed')
  reachable.now = true
  await run(5_000, () => loaded.done)
  assert.deepEqual(loaded.value, { name: 'session' })
  assert.deepEqual([imports, told, link.waits()], [2, [], undefined])
})

test('a chunk its origin serves but whose import fails again is FAMILY_LOAD_FAILED, never waited on', async (t) => {
  const url = 'https://absent.example/dist/trillion3d-guideCode-X.js'
  const { run } = server(t, [404])
  let imports = 0
  const told: EngineError[] = []
  const code = onDemand(
    'guides',
    () => (imports++, Promise.reject(fetchFailed(url))),
    (error) => told.push(error),
  )
  const loaded = outcome(code.load())
  await run(1_000, () => loaded.done)
  assert.match(String(loaded.error), /T3D-E090 FAMILY_LOAD_FAILED: the guides family did not load/)
  assert.deepEqual([imports, told.length, link.waits()], [2, 1, undefined])
})

test('a chunk the page’s policy refuses ends at once by name, the directive the page wrote to edit', async (t) => {
  forgetPolicy()
  // An address of the engine's own code: its chunks lie beside its modules.
  const url = new URL('../../geometry/cluster/trillion3d-particleCode-X.js', import.meta.url).href
  const { fire } = platform(t)
  const { run, probes } = server(t, [200])
  let imports = 0
  const told: EngineError[] = []
  const code = onDemand(
    'particles',
    async () => {
      imports++
      setTimeout(() => {
        const event = violation(url, 'enforce', 'script-src-elem')
        fire(
          Object.assign(event, {
            originalPolicy: "script-src 'self' https://policed.example/dist/trillion3d.js",
          }),
        )
      }, 0)
      throw fetchFailed(url)
    },
    (error) => told.push(error),
  )
  const loaded = outcome(code.load())
  await run(1_000, () => loaded.done)
  const error = loaded.error as EngineError
  assert.equal(error.code, 'RESOURCE_BLOCKED_BY_POLICY')
  assert.match(
    error.message,
    /particles family's code .* may not be loaded.*allow that origin in script-src,/,
  )
  assert.deepEqual(
    [error.details.family, error.details.url, error.details.directive, error.details.written],
    ['particles', url, 'script-src-elem', 'script-src'],
  )
  assert.deepEqual([imports, probes.length, told], [1, 0, [error]], 'one import, no probe')
})

test('a module that fails as it evaluates is FAMILY_LOAD_FAILED at once, nothing probed', async (t) => {
  const { run, probes } = server(t, [200])
  let imports = 0
  const code = onDemand(
    'decals',
    () => (imports++, Promise.reject(new SyntaxError('Unexpected token'))),
    () => {},
  )
  const loaded = outcome(code.load())
  await run(10, () => loaded.done)
  assert.match(
    String(loaded.error),
    /FAMILY_LOAD_FAILED: the decals family did not load: SyntaxError/,
  )
  assert.deepEqual([imports, probes.length], [1, 0])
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
  assert.deepEqual(
    [imports, told.length, code.arrived],
    [1, 1, false],
    'its module at fault, told once',
  )
  assert.deepEqual([told[0].code, told[0].details.family], ['FAMILY_LOAD_FAILED', 'guides'])
  // Not refused for good: the next ask starts a new round once the HTTP loader's longest wait
  // has passed.
  assert.equal(code.get(), undefined)
  const round = code.settled()
  await Promise.resolve()
  assert.equal(imports, 1, 'not before the wait')
  t.mock.timers.tick(RETRY_AFTER_CAP_MS)
  await round
  assert.deepEqual([imports, told.length], [2, 2])
})

test('a holder waiting for a module is told once, at the round that brings it, and the wait starts no import', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let imports = 0
  const code = onDemand(
    'ambient occlusion',
    async () => {
      if (++imports <= 1) throw new Error('CHUNK_MISSING')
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
  assert.deepEqual([imports, holder.told.length], [1, 0])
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
  const clock = handClock(t)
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

test(
  'a chunk whose address is silent while its origin answers is judged within a second, never after its probe’s whole wait',
  { timeout: 10_000 },
  async (t) => {
    const url = 'https://silent.example/dist/trillion3d-markCode-X.js'
    t.mock.method(globalThis, 'fetch', (asked: string, init: RequestInit = {}) =>
      String(asked).startsWith(url)
        ? new Promise((_, reject) =>
            init.signal?.addEventListener('abort', () => reject(new TypeError('Failed to fetch'))),
          )
        : Promise.resolve(new Response(null)),
    )
    let imports = 0
    const code = onDemand(
      'tyre marks',
      async () => {
        if (++imports === 1) throw fetchFailed(url)
        return { name: 'tyre marks' }
      },
      () => {},
    )
    const began = performance.now()
    assert.deepEqual(await code.load(), { name: 'tyre marks' })
    assert.ok(performance.now() - began < 3_000, 'judged by its origin’s answer')
  },
)

test('a chunk whose probes the page’s policy refuses is never waited on for good: its origin cannot be probed, so its failure is its own', async (t) => {
  forgetPolicy()
  const url = 'https://unprobed.example/dist/trillion3d-hairCode-X.js'
  const { fire } = platform(t)
  const { run, fetched } = server(t, ['network'])
  fetched.mock.mockImplementation(async (asked: string, init: RequestInit = {}) => {
    // `connect-src 'self'`: every probe of the CDN refused, its violation a task later.
    if (init.cache === 'no-store') setTimeout(() => fire(violation(String(asked))), 0)
    throw new TypeError('Failed to fetch')
  })
  let imports = 0
  const code = onDemand(
    'hair strands',
    () => (imports++, Promise.reject(fetchFailed(url))),
    () => {},
  )
  const loaded = outcome(code.load())
  await run(30_000, () => loaded.done)
  assert.match(String(loaded.error), /FAMILY_LOAD_FAILED: the hair strands family did not load/)
  assert.equal(link.waits(), undefined, 'nothing left waiting')
})

test('a TypeError in other words than an import’s is the module’s own, thrown as it evaluates: refused at once, nothing probed', async (t) => {
  const { run, probes } = server(t, [200])
  let imports = 0
  const code = onDemand(
    'cinematics',
    () => (imports++, Promise.reject(new TypeError('camera.cine is not a function'))),
    () => {},
  )
  const loaded = outcome(code.load())
  await run(1_000, () => loaded.done)
  assert.match(String(loaded.error), /FAMILY_LOAD_FAILED: the cinematics family .*not a function/)
  assert.deepEqual([imports, probes.length], [1, 0])
})

test('Safari’s words for an import that failed name no address: judged at the chunks’ origin', async (t) => {
  const { run, probes } = server(t, [200])
  let imports = 0
  const code = onDemand(
    'audio',
    async () => {
      if (++imports === 1) throw new TypeError('Importing a module script failed.')
      return { name: 'audio' }
    },
    () => {},
  )
  const loaded = outcome(code.load())
  await run(1_000, () => loaded.done)
  assert.deepEqual([loaded.value, imports, probes.length], [{ name: 'audio' }, 2, 1])
})

test('a policy violation fired before the import rejects is heard: the page is listened to before the first import', async (t) => {
  forgetPolicy()
  const url = new URL('../../geometry/cluster/trillion3d-decalCode-X.js', import.meta.url).href
  const { fire } = platform(t)
  const { run, probes } = server(t, [200])
  const code = onDemand(
    'decals',
    async () => {
      fire(violation(url, 'enforce', 'script-src-elem'))
      throw fetchFailed(url)
    },
    () => {},
  )
  const loaded = outcome(code.load())
  await run(1_000, () => loaded.done)
  assert.equal((loaded.error as EngineError).code, 'RESOURCE_BLOCKED_BY_POLICY')
  assert.equal(probes.length, 0)
})

test('Firefox’s words naming no address are an import’s failed fetch too', async (t) => {
  const { run } = server(t, [200])
  let imports = 0
  const code = onDemand(
    'page audio',
    async () => {
      if (++imports === 1) throw new TypeError('error loading dynamically imported module')
      return { name: 'page audio' }
    },
    () => {},
  )
  const loaded = outcome(code.load())
  await run(1_000, () => loaded.done)
  assert.deepEqual([loaded.value, imports], [{ name: 'page audio' }, 2])
})
