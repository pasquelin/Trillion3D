// Some browsers keep a failed import's failure under its address and never fetch it again
// (#1635): a family whose chunk the CDN bundle names (`at`) is asked again at an address of that
// chunk's own, by a fragment the server never sees; one the bundle does not name is asked again as
// it is, its import left to the bundler that made it.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { onDemand } from './onDemand.ts'
import { RETRY_AFTER_CAP_MS } from '../../geometry/cluster/retryCap.ts'
import { outcome, server } from '../../geometry/cluster/checked.fixture.ts'
import { fetchFailed } from './onDemand.fixture.ts'

const SAFARI = () => new TypeError('Importing a module script failed.')

test('a bundle chunk whose failure the browser keeps lands once the network is back, at an address of its own, Safari too', async (t) => {
  const chunk = 'https://kept.example/dist/trillion3d-catalogueCode-X.js'
  const { run, reachable } = server(t, [200])
  reachable.now = false
  const asked: (string | undefined)[] = []
  const code = onDemand(
    'ragdoll catalogue',
    async (address?: string) => {
      asked.push(address)
      if (address === undefined || reachable.now === false) throw SAFARI()
      return { name: 'ragdoll catalogue' }
    },
    () => {},
  )
  code.at(chunk)
  const loaded = outcome(code.load())
  await run(12_000)
  assert.deepEqual([loaded.done, asked.length], [false, 1], 'one import, then the gate waits')
  reachable.now = true
  await run(5_000, () => loaded.done)
  assert.deepEqual(loaded.value, { name: 'ragdoll catalogue' })
  assert.equal(asked.length, 2)
  const again = new URL(asked[1] ?? '')
  assert.equal(again.href.slice(0, chunk.length), chunk, 'its own chunk, from the bundle’s table')
  assert.notEqual(again.hash, '', 'by a fragment the server never sees')
})

test('an unbundled chunk whose error names its URL is asked at an address of its own', async (t) => {
  const url = 'https://vite.example/assets/catalogueCode-abc.js'
  const { run } = server(t, [200])
  const asked: (string | undefined)[] = []
  const code = onDemand(
    'ragdoll catalogue',
    async (address?: string) => {
      asked.push(address)
      if (asked.length === 1) throw fetchFailed(url)
      return { name: 'ragdoll catalogue' }
    },
    () => {},
  )
  const loaded = outcome(code.load())
  await run(1_000, () => loaded.done)
  assert.deepEqual(loaded.value, { name: 'ragdoll catalogue' })
  assert.equal(asked[0], undefined)
  assert.ok(asked[1]?.startsWith(`${url}#`), `the URL its error named, of its own: ${asked[1]}`)
})

test('an unbundled chunk whose error names no URL is asked again as it is', async (t) => {
  const { run } = server(t, [200])
  const asked: (string | undefined)[] = []
  const code = onDemand(
    'ragdoll catalogue',
    async (address?: string) => {
      asked.push(address)
      if (asked.length === 1) throw SAFARI()
      return { name: 'ragdoll catalogue' }
    },
    () => {},
  )
  const loaded = outcome(code.load())
  await run(1_000, () => loaded.done)
  assert.deepEqual([loaded.value, asked], [{ name: 'ragdoll catalogue' }, [undefined, undefined]])
})

test('an address of its own is kept from round to round, a new one made only after it failed', async (t) => {
  const chunk = 'https://absent.example/dist/trillion3d-guideCode-X.js'
  const { run, clock } = server(t, [404])
  const asked: (string | undefined)[] = []
  const code = onDemand(
    'guides',
    (address?: string) => (asked.push(address), Promise.reject(fetchFailed(address ?? chunk))),
    () => {},
  )
  code.at(chunk)
  const first = outcome(code.load())
  await run(1_000, () => first.done)
  const tried = asked.length
  clock.now += RETRY_AFTER_CAP_MS
  t.mock.timers.tick(RETRY_AFTER_CAP_MS)
  const second = outcome(code.load())
  await run(1_000, () => second.done)
  assert.equal(asked[0], undefined, 'the first import as the bundle folds it')
  const own = asked.slice(1)
  assert.ok(own.every((address) => address?.startsWith(`${chunk}#`)))
  assert.equal(new Set(own).size, own.length, 'a new address after each failure, none asked twice')
  assert.ok(asked.length > tried, 'a second round')
  assert.notEqual(asked[tried], undefined, 'the next round starts at its own address')
})

test('no message, probe or verdict names an address’s own fragment', async (t) => {
  const chunk = 'https://absent.example/dist/trillion3d-guideCode-Y.js'
  const { run, fetched } = server(t, [404])
  const code = onDemand(
    'guides',
    (address?: string) => Promise.reject(fetchFailed(address ?? chunk)),
    () => {},
  )
  code.at(chunk)
  const loaded = outcome(code.load())
  await run(1_000, () => loaded.done)
  assert.doesNotMatch(String(loaded.error), /#t3d-/)
  const { details } = loaded.error as EngineError
  assert.doesNotMatch(String(details.cause), /#t3d-/, 'its cause’s words too')
  for (const [asked] of fetched.mock.calls.map((call) => call.arguments))
    assert.doesNotMatch(String(asked), /#t3d-/)
})
