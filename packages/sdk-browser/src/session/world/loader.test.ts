// A manifest a world loads is read once (`worldModelLoader`): a load naming it again — at the same
// address, however written — waits for that read and places its model again (`placeModel`,
// `models/modelJoin.test.ts`). Oracle: the reads `fetch` was asked for.
import test from 'node:test'
import assert from 'node:assert/strict'
import { worldModelLoader } from './loader.ts'
import { createPageCache } from '../../geometry/streaming/pageCache.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { modelInstancing } from '../../../../sdk-core/src/world/object/instances.ts'
import { loadedModel, meshLinks } from './models/models.fixture.ts'
import { isModelInstances } from './models/modelInstances.ts'
import { families } from '../host/families.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

test('a compiled model is read by the manifest’s family, fetched by the first load of one', async () => {
  assert.equal(families.manifestLoad.arrived, false, 'nothing loaded, nothing fetched')
  const original = globalThis.fetch
  // A pointer that says it is a compiled model, and nothing more: its read is refused.
  globalThis.fetch = (async () => new Response('{"status":"ready"}')) as typeof fetch
  try {
    const load = worldModelLoader(Promise.resolve(), undefined, createPageCache())
    await assert.rejects(load('http://cache.test/one/manifest.json', {}))
    assert.equal(families.manifestLoad.arrived, true, 'the read ran in the family')
  } finally {
    globalThis.fetch = original
  }
})

test('a manifest loaded again is read once, and each load places its model again', async () => {
  const asked: string[] = []
  const original = globalThis.fetch
  // Every read is refused after it is counted: the first load fails, and a failed read is asked
  // again by the next load, never handed to it.
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    asked.push(String(input))
    throw new Error('offline')
  }) as typeof fetch
  try {
    const url = 'http://cache.test/emerald/manifest.json'
    // What one load reads, retries included (`checked`).
    await worldModelLoader(Promise.resolve(), undefined, createPageCache())(url, {}).catch(() => {})
    const once = asked.length
    asked.length = 0
    const load = worldModelLoader(Promise.resolve(), undefined, createPageCache())
    const results = await Promise.allSettled([load(url, {}), load(url, {})])
    assert.deepEqual(
      results.map((r) => r.status),
      ['rejected', 'rejected'],
    )
    assert.ok(once > 0)
    assert.equal(asked.length, once, 'two loads in flight read the manifest once')
    await load('http://cache.test/emerald/./manifest.json', {}).catch(() => {})
    assert.equal(asked.length, 2 * once, 'a failed read is asked again, under the same address')
  } finally {
    globalThis.fetch = original
  }
})

/** A `fetch` whose every read of a folder waits until that folder is refused (`refuse`), then
 *  fails: a load's read is asked again a few times before the load fails. */
function gatedFetch() {
  const refused = new Set<string>(),
    waiting: (() => void)[] = []
  const fetch = (async (input: RequestInfo | URL) => {
    const folder = new URL(String(input)).pathname.split('/')[1]!
    while (!refused.has(folder)) await new Promise<void>((wake) => waiting.push(wake))
    throw new Error('offline')
  }) as typeof globalThis.fetch
  const refuse = (folder: string) => {
    refused.add(folder)
    waiting.splice(0).forEach((wake) => wake())
  }
  return { fetch, refuse }
}

test('every load flies until its model is in the scene or its load failed, a session open or not', async () => {
  const original = globalThis.fetch
  const gated = gatedFetch()
  globalThis.fetch = gated.fetch
  try {
    let held = false
    const load = worldModelLoader(Promise.resolve(), undefined, createPageCache(), () => held)
    assert.deepEqual([load.loading(), load.flying()], [undefined, undefined], 'none in flight')
    const before = load('http://cache.test/before/manifest.json', {}).catch(() => {})
    held = true // a session opens: the loads asked from now on join it, none waits for them
    const after = load('http://cache.test/after/manifest.json', {}).catch(() => {})
    gated.refuse('before')
    await before
    await turns(1)
    assert.equal(load.loading(), undefined, 'the first session waited for the load before it')
    assert.ok(load.flying(), 'the load asked after it still flies')
    gated.refuse('after')
    await after
    await turns(1)
    assert.equal(load.flying(), undefined, 'failed: none flies')
  } finally {
    globalThis.fetch = original
  }
})

test('a world’s loader answers copies of the models it reads (`object.instances`)', () => {
  const { loaded } = loadedModel(meshLinks(1))
  modelInstancing.place = undefined
  assert.throws(() => object.instances(loaded, { capacity: 2 }), { code: 'INVALID_INSTANCES' })
  worldModelLoader(Promise.resolve(), undefined, createPageCache())
  const copies = object.instances(loaded, { capacity: 2 })
  assert.ok(isModelInstances(copies) && copies.record === loaded.record)
})
