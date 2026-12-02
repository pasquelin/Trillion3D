// The levels the engine is prepared at (`prepareEngine`) under the default options, `'auto'`: the
// preparation runs no hardware benchmark and keeps no result; it compiles at the levels the first
// world opens with — a result kept for the adapter, else what `'auto'` draws while it measures —, so
// that world compiles no program again. On the engine's own worlds over the mock device
// (`prepareEngine.fixture.ts`), its adapter stated, the page's storage and the benchmark's family
// stood in.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'
import { QUALITY_GROUPS } from '../../../../sdk-core/src/runtime/renderSettings.ts'
import { adapterKey } from '../../../../sdk-core/src/modules/benchmark/engine.ts'
import { keptRecord } from '../../../../sdk-core/src/modules/benchmark/benchmarkResult.ts'
import { families } from '../host/families.ts'
import type { runHardwareBenchmark } from '../../modules/benchmark/hardwareBenchmark.ts'
import { boxWorld, compiled, preparedPage, programsOf } from './prepareEngine.fixture.ts'
import { prepareEngine } from './prepareEngine.ts'
import type { createWorld } from './world.ts'

/** The adapter the mock device states, under which a result is kept. */
const ADAPTER = { vendor: 'v', architecture: 'a', device: 'd', description: 'x' }

/** A measure whose indices give the groups above `balanced`: the graphics ones `max`, the others
 *  `fine`. */
const MEASURED = {
  cpuIndex: 60,
  gpuIndex: 200,
  cpuSteps: [],
  gpuSteps: [],
  workScale: 10,
  gpuWorkScale: 10,
  gpuMultiplier: 1,
}

/** The page's storage, a map of its own, given back after `t`. */
function pageStorage(t: TestContext) {
  const items = new Map<string, string>()
  const storage = {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  }
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage })
  t.after(() => Reflect.deleteProperty(globalThis, 'localStorage'))
  return items
}

/** The benchmark family's stand-in, its loads counted: a run answers `MEASURED` on `ADAPTER` at
 *  once, or never while `held.on` — until its test ends. */
function benchmarkStandIn(t: TestContext) {
  const ended = createDeferred<void>()
  t.after(() => ended.resolve())
  const held = { on: false }
  const run: typeof runHardwareBenchmark = async (_options, signal) => {
    if (held.on) await ended.promise
    signal?.throwIfAborted()
    return { result: MEASURED, adapter: adapterKey(ADAPTER) }
  }
  const loads = t.mock.method(families.benchmark, 'load', async () => ({
    runHardwareBenchmark: run,
  }))
  return { loads, held }
}

/** The distinct levels of `world`'s groups. */
const levelsOf = (world: ReturnType<typeof createWorld>) =>
  new Set(QUALITY_GROUPS.map((group) => world.quality.get(group)))

/** A world of the default options opened on the prepared device `gpu`, every compile it asked
 *  landed, none of them new. */
async function openedPrepared(t: TestContext, gpu: ReturnType<typeof preparedPage>['gpu']) {
  const prepared = programsOf(gpu).length
  const world = boxWorld(t, gpu, {})
  await world.awaitPages()
  await compiled(gpu.device)
  assert.deepEqual(programsOf(gpu).slice(prepared), [], 'every program found made')
  return world
}

test('the default preparation, nothing kept, runs no benchmark and keeps nothing: it compiles what auto opens with', async (t) => {
  const { gpu, page } = preparedPage(t, ADAPTER)
  const stored = pageStorage(t)
  const { loads, held } = benchmarkStandIn(t)
  await prepareEngine().ready
  assert.equal(loads.mock.callCount(), 0, 'no benchmark run started')
  assert.deepEqual([...stored.keys()], [], 'nothing kept for the adapter')
  held.on = true // the world's own run measures beside it, never answering
  const world = await openedPrepared(t, gpu)
  assert.deepEqual(levelsOf(world), new Set(['balanced']), 'auto’s level while it measures')
  world.dispose()
  page.show('hidden')
})

test('a result kept for the adapter: the preparation compiles at its levels, measuring nothing', async (t) => {
  const { gpu, page } = preparedPage(t, ADAPTER)
  const stored = pageStorage(t)
  const record = JSON.stringify(keptRecord(MEASURED, adapterKey(ADAPTER)))
  stored.set('trillion3d.hardwareBenchmark', record)
  const { loads } = benchmarkStandIn(t)
  await prepareEngine().ready
  const world = await openedPrepared(t, gpu)
  assert.deepEqual(levelsOf(world), new Set(['max', 'fine']), 'the kept result’s levels')
  assert.equal(loads.mock.callCount(), 0, 'nothing measured')
  assert.equal(stored.get('trillion3d.hardwareBenchmark'), record, 'the kept result untouched')
  world.dispose()
  page.show('hidden')
})
