// The hardware benchmark is a module, on by default: a world that says nothing of it measures as it
// always did — under 'auto' with nothing kept for its adapter, one run once its first image is
// shown, that image drawn at 'balanced', its code asked once and its worker started once —; off, the machine is never measured: no code asked, no
// worker started, 'auto' reading the result kept for the adapter, else every group at max, and a
// run asked refused (MODULE_OFF) before anything is fetched. Its stop refuses a run under way at
// once, wherever it stands, its worker terminated and nothing kept; its start starts none. How the
// worlds of a page share a measure is `benchmarkShared.test.ts`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { BENCHMARK_MODULE } from '../../../../sdk-core/src/modules/benchmark/descriptor.ts'
import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'
import { QUALITY_GROUPS } from '../../../../sdk-core/src/runtime/renderSettings.ts'
import { KEPT } from './benchmark.fixture.ts'
import { ADAPTER, OFF, settle, worldOf, type Made } from './benchmarkModule.fixture.ts'
import { createPageStore } from './benchmarkSource.ts'
import { fakePage } from '../../session/world/fakePage.fixture.ts'

test('the benchmark module is on by default and has no parts', () => {
  assert.deepEqual(
    [BENCHMARK_MODULE.name, BENCHMARK_MODULE.enabledByDefault, BENCHMARK_MODULE.parts],
    ['benchmark', true, []],
  )
})

test('no word: auto with nothing kept measures once, after its first image', async (t) => {
  const { modules, quality: q, decided, asked, worker, source } = worldOf(t, 'auto')
  assert.deepEqual(modules.page.state('benchmark'), { enabled: true, by: 'default', parts: {} })
  await decided() // its first image's levels written, the run under way
  await settle()
  assert.deepEqual(
    [asked.loads, asked.workers, worker.posted, worker.terminated],
    [1, 1, 20, true],
    'its code asked once, one worker running ten runs of each test, given back',
  )
  const found = q.hardware
  assert.ok(found?.cpuIndex, 'what it found is drawn')
  assert.equal((await source.saved())?.cpuIndex, found.cpuIndex, 'kept for the adapter')
})

test("auto with nothing kept: its first image drawn at 'balanced', the run started only once that image is shown", async (t) => {
  const shown = createDeferred<void>()
  const { quality: q, decided, asked } = worldOf(t, 'auto', { shown: shown.promise })
  await decided()
  await settle()
  const levels = () => new Set(QUALITY_GROUPS.map((group) => q.get(group)))
  assert.deepEqual(levels(), new Set(['balanced']), 'its first image at the measuring level')
  assert.deepEqual([asked.loads, asked.workers], [0, 0], 'nothing fetched nor run before it')
  shown.resolve()
  await settle()
  assert.deepEqual([asked.loads, asked.workers], [1, 1], 'measured once it is shown')
  assert.ok(q.hardware?.cpuIndex, 'what it found is drawn')
})

test('auto with nothing kept: a page hidden as its first image is shown measures once it is shown again', async (t) => {
  const page = fakePage(t)
  const shown = createDeferred<void>()
  const { decided, asked } = worldOf(t, 'auto', { shown: shown.promise })
  await decided()
  page.show('hidden')
  shown.resolve()
  await settle()
  assert.deepEqual([asked.loads, asked.workers], [0, 0], 'nothing fetched nor run while hidden')
  page.show('visible')
  await settle()
  assert.deepEqual([asked.loads, asked.workers], [1, 1], 'measured once shown')
})

test('a world that never asks: its start and its stop fetch nothing', async (t) => {
  const { modules, asked } = worldOf(t, 'max')
  for (const on of [false, true, false, true]) modules.page.set('benchmark', on)
  await settle()
  assert.deepEqual([asked.loads, asked.workers], [0, 0])
})

test('off: auto draws the result kept for the adapter; a run asked is refused before its code', async (t) => {
  const store = createPageStore()
  const found = async () => async () => ({ result: KEPT, adapter: ADAPTER })
  await worldOf(t, 'max', { store, load: found }).quality.benchmark() // an earlier visit's run
  const { modules, quality: q, decided, asked } = worldOf(t, 'auto', { store })
  modules.page.set('benchmark', false)
  await decided()
  assert.deepEqual(new Set(QUALITY_GROUPS.map((group) => q.get(group))), new Set(['balanced']))
  assert.equal(q.hardware?.gpuIndex, 30, 'the kept result is read')
  await assert.rejects(q.benchmark(), OFF)
  assert.deepEqual([asked.loads, asked.workers], [0, 0], 'nothing fetched, no worker')
})

test('off with nothing kept: every group at max, the machine never measured', async (t) => {
  const { modules, quality: q, decided, asked } = worldOf(t, 'auto')
  modules.page.set('benchmark', false)
  await decided()
  assert.deepEqual(new Set(QUALITY_GROUPS.map((group) => q.get(group))), new Set(['max']))
  assert.equal(q.hardware, null)
  assert.deepEqual([asked.loads, asked.workers], [0, 0])
})

/** A run asked of `world`, the module stopped where the run stands held, the hold then let go
 *  (`release`): the run refused, nothing kept; and the module started again: nothing resumes. */
async function stoppedRun(world: ReturnType<typeof worldOf>, release: () => void) {
  const run = world.quality.benchmark()
  await settle()
  world.modules.page.set('benchmark', false)
  release()
  await assert.rejects(run, OFF)
  const asked = { ...world.asked }
  world.modules.page.set('benchmark', true)
  await settle()
  assert.deepEqual(world.asked, asked, 'its start starts nothing')
  assert.equal(await world.source.saved(), null, 'nothing kept')
  assert.equal(world.quality.hardware, null)
}

test('stopped while the device is granted: no code fetched', async (t) => {
  const grant = createDeferred<void>()
  const world = worldOf(t, 'max', { granted: grant.promise })
  await stoppedRun(world, grant.resolve)
  assert.deepEqual([world.asked.loads, world.asked.workers], [0, 0])
})

test('stopped while its code arrives: no worker started', async (t) => {
  const arrival = createDeferred<void>()
  const world = worldOf(t, 'max', { arrival: arrival.promise })
  await stoppedRun(world, arrival.resolve)
  assert.deepEqual([world.asked.loads, world.asked.workers], [1, 0])
})

test('stopped during the processor tests: its worker terminated, no test run after', async (t) => {
  const world = worldOf(t, 'max', { holds: true })
  await stoppedRun(world, world.worker.answer)
  const { asked, worker } = world
  assert.deepEqual([asked.loads, asked.workers, worker.posted, worker.terminated], [1, 1, 1, true])
})

test('the world disposed stops its run as the module’s stop does: no worker started', async (t) => {
  const arrival = createDeferred<void>()
  const world = worldOf(t, 'max', { arrival: arrival.promise })
  const run = world.quality.benchmark()
  await settle()
  world.dispose()
  arrival.resolve()
  await assert.rejects(run, /WORLD_DISPOSED/)
  assert.deepEqual([world.asked.loads, world.asked.workers], [1, 0])
})

test('stopped during the last graphics round, which the device cannot recall: nothing kept', async (t) => {
  const round = createDeferred<void>()
  const load = async () => async () => (await round.promise, { result: KEPT, adapter: ADAPTER })
  await stoppedRun(worldOf(t, 'max', { load }), round.resolve)
})

test('its stop refuses a run at once, the device, its work or the code still on its way', async (t) => {
  for (const held of ['granted', 'flushed', 'arrival'] as const) {
    const hold = createDeferred<void>()
    const made: Made = {}
    made[held] = hold.promise
    const world = worldOf(t, 'max', made)
    let refused: { code?: string } | undefined
    world.quality.benchmark().catch((error: { code?: string }) => (refused = error))
    await settle()
    world.modules.page.set('benchmark', false)
    await settle()
    assert.equal(refused?.code, 'MODULE_OFF', `refused while held by its ${held}`)
    hold.resolve()
    await settle()
    const fetched = held === 'arrival' ? 1 : 0
    assert.deepEqual([world.asked.loads, world.asked.workers], [fetched, 0], 'nothing more after')
  }
})
