// A failed import of the engine's code judged as a read is: the network's waits at its origin's
// gate, an origin that answers sends it again once, a module's own fault ends it at once, and each
// browser's words for a failed fetch are told from a module's own error.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import type { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { onDemand } from './onDemand.ts'
import { link } from '../../geometry/cluster/connectivity.ts'
import { outcome, server } from '../../geometry/cluster/checked.fixture.ts'
import { fetchFailed } from './onDemand.fixture.ts'

/** The family `name` loaded over an origin answering `answers`, its import throwing what `fails`
 *  gives its attempt, counted from 1 — its module where it gives nothing —, led `ms` till it is
 *  done: the load's outcome, the imports tried, the probes sent and what the world was told. */
async function loadedFamily(
  t: TestContext,
  name: string,
  fails: (attempt: number) => unknown,
  { answers = [200], ms = 1_000 }: { answers?: Parameters<typeof server>[1]; ms?: number } = {},
) {
  const { run, probes } = server(t, answers)
  const imports = { count: 0 }
  const told: EngineError[] = []
  const code = onDemand(
    name,
    async () => {
      const error = fails(++imports.count)
      if (error) throw error
      return { name }
    },
    (error) => told.push(error),
  )
  const loaded = outcome(code.load())
  await run(ms, () => loaded.done)
  return { code, loaded, imports, probes, told }
}

test('an import that fails once while its origin answers goes again at once, as a read does', async (t) => {
  const url = 'https://blip.example/dist/trillion3d-effectCode-X.js'
  const { code, loaded, imports, probes, told } = await loadedFamily(
    t,
    'effects',
    (attempt) => attempt === 1 && fetchFailed(url),
  )
  assert.deepEqual(loaded.value, { name: 'effects' })
  assert.deepEqual(
    [imports.count, code.arrived, told, probes.length],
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
  const { loaded, imports, told } = await loadedFamily(t, 'guides', () => fetchFailed(url), {
    answers: [404],
  })
  assert.match(String(loaded.error), /T3D-E090 FAMILY_LOAD_FAILED: the guides family did not load/)
  assert.deepEqual([imports.count, told.length, link.waits()], [2, 1, undefined])
})

/** A module's own fault, thrown as it evaluates: its family, its error, how long it is led, and
 *  how it is refused. */
const OWN_FAULTS = [
  {
    name: 'a module that fails as it evaluates is FAMILY_LOAD_FAILED at once, nothing probed',
    family: 'decals',
    error: () => new SyntaxError('Unexpected token'),
    ms: 10,
    refused: /FAMILY_LOAD_FAILED: the decals family did not load: SyntaxError/,
  },
  {
    name: 'a TypeError in other words than an import’s is the module’s own, thrown as it evaluates: refused at once, nothing probed',
    family: 'cinematics',
    error: () => new TypeError('camera.cine is not a function'),
    ms: 1_000,
    refused: /FAMILY_LOAD_FAILED: the cinematics family .*not a function/,
  },
]

for (const { name, family, error, ms, refused } of OWN_FAULTS)
  test(name, async (t) => {
    const { loaded, imports, probes } = await loadedFamily(t, family, error, { ms })
    assert.match(String(loaded.error), refused)
    assert.deepEqual([imports.count, probes.length], [1, 0])
  })

/** Each browser's words for an import whose fetch failed, naming no address: judged at the chunks'
 *  origin, which answers, so the import goes again. */
const FAILED_FETCH_WORDS = [
  {
    name: 'Safari’s words for an import that failed name no address: judged at the chunks’ origin',
    family: 'audio',
    words: 'Importing a module script failed.',
  },
  {
    name: 'Firefox’s words naming no address are an import’s failed fetch too',
    family: 'page audio',
    words: 'error loading dynamically imported module',
  },
]

for (const { name, family, words } of FAILED_FETCH_WORDS)
  test(name, async (t) => {
    const { loaded, imports, probes } = await loadedFamily(
      t,
      family,
      (attempt) => attempt === 1 && new TypeError(words),
    )
    assert.deepEqual([loaded.value, imports.count, probes.length], [{ name: family }, 2, 1])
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
