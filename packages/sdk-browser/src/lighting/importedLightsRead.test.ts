import test from 'node:test'
import assert from 'node:assert/strict'
import { loadImportedLights } from './importedLights.ts'
import { answering, refusedWith } from '../geometry/cluster/answers.fixture.ts'
import { QUICK_TRIES } from '../geometry/cluster/readBackoff.ts'

const BASE = 'https://cache.test/model/'

test('a cache without its lights — a 404, or the 403 of a store that hides it — has none', async (t) => {
  for (const status of [404, 403]) {
    t.mock.restoreAll()
    answering(t, 'lights.json', [status])
    assert.deepEqual(await loadImportedLights(BASE), { lights: [], rejected: {} })
  }
})

test('a lights read aborted while its body arrives rejects, never answering no lights', async (t) => {
  const abort = new AbortController()
  // The body breaks off as the read is aborted, the way a browser's does.
  const body = new ReadableStream({
    pull(stream) {
      abort.abort(new Error('closed'))
      stream.error(new DOMException('Aborted', 'AbortError'))
    },
  })
  answering(t, 'lights.json', [200], () => body)
  await assert.rejects(loadImportedLights(BASE, abort.signal), /closed/)
})

test('a lights file the server refuses otherwise (a 503 at every quick try, a 401) fails the read by its address', async (t) => {
  for (const status of [503, 401]) {
    t.mock.restoreAll()
    t.mock.method(Math, 'random', () => 0) // no wait between the quick tries
    const asked = answering(t, 'lights.json', [status])
    await assert.rejects(loadImportedLights(BASE), refusedWith(status, 'lights.json'))
    assert.equal(asked.length, status === 503 ? QUICK_TRIES : 1)
  }
})

test('a sun’s shadow distance the compiler wrote reaches its light, one the contract refuses is counted', async (t) => {
  const sun = (id: string, extra: object) => ({
    ...{ id, kind: 'directional', direction: [0, -1, 0], color: [1, 1, 1] },
    ...{ intensity: 1, castsShadow: true },
    ...extra,
  })
  const file = {
    version: 4,
    lights: [
      sun('near', { shadowDistance: 250 }),
      sun('none', { shadowDistance: 0 }),
      sun('plain', {}),
      sun('bad', { shadowDistance: -3 }),
    ],
  }
  answering(t, 'lights.json', [200], () => JSON.stringify(file))
  const { lights, rejected } = await loadImportedLights(BASE)
  assert.deepEqual(
    lights.map((light) => [light.id, light.shadowDistance]),
    [
      ['near', 250],
      ['none', 0],
      ['plain', undefined],
    ],
  )
  assert.deepEqual(rejected, { 'light-refused-by-contract': 1 })
})
