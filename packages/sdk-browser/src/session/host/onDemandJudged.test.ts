// A failed import of the engine's code judged as a read is: the network's waits at its origin's
// gate, an origin that answers sends it again once, a module's own fault ends it at once, and each
// browser's words for a failed fetch are told from a module's own error.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { onDemand } from './onDemand.ts'
import { link } from '../../geometry/cluster/connectivity.ts'
import { outcome, server } from '../../geometry/cluster/checked.fixture.ts'
import { fetchFailed } from './onDemand.fixture.ts'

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

// Some browsers keep a failed import's failure under its address and never fetch it again
// (#1635): once its fetch failed, the chunk is asked at an address of its own.
test('a chunk whose failure the browser keeps lands once the network is back, asked at an address of its own', async (t) => {
  const url = 'https://kept.example/dist/trillion3d-catalogueCode-X.js'
  const { run, reachable } = server(t, [200])
  reachable.now = false
  const asked: (string | undefined)[] = []
  const code = onDemand(
    'ragdoll catalogue',
    async (address?: string) => {
      asked.push(address)
      if (address === undefined || reachable.now === false) throw fetchFailed(address ?? url)
      return { name: 'ragdoll catalogue' }
    },
    () => {},
  )
  const loaded = outcome(code.load())
  await run(12_000)
  assert.deepEqual([loaded.done, asked.length], [false, 1], 'one import, then the gate waits')
  reachable.now = true
  await run(5_000, () => loaded.done)
  assert.deepEqual(loaded.value, { name: 'ragdoll catalogue' })
  assert.equal(asked.length, 2)
  const again = new URL(asked[1] ?? '')
  assert.equal(again.href.slice(0, url.length), url, 'its own chunk, from its own origin')
  assert.notEqual(again.hash, '', 'at an address of its own, by a fragment the server never sees')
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
