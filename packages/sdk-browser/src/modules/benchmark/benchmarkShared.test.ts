// The worlds of a page share the benchmark's measure: one at a time on an adapter, a stopped one
// included until it ends; worlds on one device wait on one measure, each under its own stop, the
// measure going on while one of them still waits on it; a world on another device of the adapter
// measures on its own, after it. A run asked again once its stop ended measures anew. The run
// 'auto' makes, which waits for the first image, measures nothing once a result is kept.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'
import { KEPT } from './benchmark.fixture.ts'
import { ADAPTER, INFO, OFF, keptLoad, worldOf, type Made } from './benchmarkModule.fixture.ts'
import { settle } from '../../session/world/quality.fixture.ts'
import { createPageStore } from './benchmarkSource.ts'

test('a run its stop ended is asked again: a measure of its own, started once the stopped one ended', async (t) => {
  const round = createDeferred<void>()
  let loads = 0
  const found = { result: KEPT, adapter: ADAPTER }
  const load = async () => (loads++, async () => (await round.promise, found))
  const world = worldOf(t, 'max', { load })
  const ended = world.quality.benchmark()
  await settle() // its measure in its last graphics round, which no stop recalls
  world.modules.page.set('benchmark', false)
  world.modules.page.set('benchmark', true)
  const again = world.quality.benchmark()
  await assert.rejects(ended, OFF)
  await settle()
  assert.equal(loads, 1, 'the new measure waits while the stopped one’s round runs on the device')
  round.resolve()
  assert.equal((await again).gpuIndex, 30, 'measured anew')
  assert.equal(loads, 2, 'its code asked again: the stopped measure joined by none')
})

/** Two worlds of a page drawing on one device, waiting on one measure, under way while the
 *  first's worker holds its first test. */
async function sharedRun(t: TestContext) {
  const store = createPageStore()
  const first = worldOf(t, 'max', { store, holds: true })
  const second = worldOf(t, 'max', { store, device: first.device })
  const runs = [first.quality.benchmark()]
  await settle()
  runs.push(second.quality.benchmark())
  await settle()
  assert.deepEqual([first.asked.loads, second.asked.loads], [1, 0], 'one measure for the two')
  return { first, second, runs }
}

test('a measure two worlds share goes on for the one whose module runs', async (t) => {
  const { first, runs } = await sharedRun(t)
  first.modules.page.set('benchmark', false)
  await assert.rejects(runs[0], OFF)
  first.worker.answer()
  assert.ok((await runs[1]).cpuIndex, 'the second world measured')
  assert.equal(first.worker.terminated, true)
})

test('a measure two worlds share ends at once for the one whose module stops', async (t) => {
  const { first, second, runs } = await sharedRun(t)
  second.modules.page.set('benchmark', false)
  first.worker.answer()
  await assert.rejects(runs[1], OFF)
  assert.equal(second.quality.hardware, null, 'nothing drawn by the world switched off')
  assert.ok((await runs[0]).cpuIndex, 'the first world measured')
})

test('a world on another device of the adapter joins no measure: its own runs there, after', async (t) => {
  const store = createPageStore()
  const first = worldOf(t, 'max', { store, holds: true })
  const second = worldOf(t, 'max', { store })
  const runs = [first.quality.benchmark()]
  await settle()
  runs.push(second.quality.benchmark())
  await settle()
  assert.equal(second.asked.loads, 0, 'its measure waits for the first one to end')
  // The first world leaves: the page may give its device back.
  first.modules.page.set('benchmark', false)
  first.worker.answer()
  await assert.rejects(runs[0], OFF)
  assert.ok((await runs[1]).cpuIndex, 'the second world measured')
  const { loads, workers } = second.asked
  assert.deepEqual([loads, workers], [1, 1], 'its own measure, with its own code, on its device')
})

test('a measure stopped while the one before it runs never empties its device’s queue', async (t) => {
  const round = createDeferred<void>()
  const first = worldOf(t, 'max', { load: keptLoad(round.promise) })
  let flushed = 0
  const queue = { onSubmittedWorkDone: async () => void flushed++ }
  const second = worldOf(t, 'max', { device: { features: new Set(), adapterInfo: INFO, queue } })
  const runs = [first.quality.benchmark()]
  await settle()
  runs.push(second.quality.benchmark())
  await settle()
  second.modules.page.set('benchmark', false)
  await assert.rejects(runs[1], OFF)
  round.resolve()
  await runs[0]
  await settle()
  assert.equal(flushed, 0, 'its device given no wait once the measure before it ended')
})

test('two worlds on two devices of the adapter, in auto with nothing kept, measure once; runs the page asks each measure', async (t) => {
  const store = createPageStore()
  const first = worldOf(t, 'auto', { store, holds: true })
  const second = worldOf(t, 'auto', { store })
  await settle() // the second world's measure waits for the first one's, held in its first test
  first.worker.answer()
  await settle() // the two runs, never waited for by either world's opening, answered
  assert.deepEqual([first.asked.loads, second.asked.loads], [1, 0], 'one measure for the two')
  assert.ok(second.quality.hardware?.cpuIndex, 'the second world draws what the first found')
  // Asked by the page in one turn: the second waits for the first and measures all the same.
  await Promise.all([first.quality.benchmark(), second.quality.benchmark()])
  assert.deepEqual([first.asked.loads, second.asked.loads], [2, 1])
})

test('a run the page asks before the first image answers auto: no second measure once it is shown (#1720)', async (t) => {
  // Kept for the adapter; then nowhere: a store that refuses, an adapter the device does not state.
  const refuses = () => {
    throw new Error('SecurityError')
  }
  const refused = () => ({ visit: 'refused', getItem: refuses, setItem: refuses })
  const queue = { onSubmittedWorkDone: async () => {} }
  const unnamed = { features: new Set(), queue }
  for (const made of [{}, { store: refused }, { device: unnamed }]) await answersAuto(t, made)
})

/** A world under 'auto' made as `made`, whose page runs the benchmark before its first image: that
 *  run answers the one 'auto' asked. */
async function answersAuto(t: TestContext, made: Made) {
  const shown = createDeferred<void>()
  const { quality: q, decided, asked } = worldOf(t, 'auto', { ...made, shown: shown.promise })
  await decided() // auto's run asked, waiting for the first image
  const found = await q.benchmark()
  assert.equal(asked.loads, 1)
  shown.resolve()
  await settle()
  assert.equal(asked.loads, 1, 'the machine, now drawing, is not measured again')
  assert.equal(q.hardware?.cpuIndex, found.cpuIndex)
}

/** The page's visits over one local storage, a page's store each: what a visit's next world reads
 *  once its page measured `cpuIndex` and `gpuIndex`, and what a visit reads before any measure. */
function visits(t: TestContext) {
  const items = new Map<string, string>()
  const localStorage = {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  }
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: localStorage })
  t.after(() => Reflect.deleteProperty(globalThis, 'localStorage'))
  const saved = async (store = createPageStore()) =>
    (await worldOf(t, 'max', { store }).source.saved())?.cpuIndex
  const measured = async (cpuIndex: number, gpuIndex: number | null, store = createPageStore()) => {
    const result = { ...KEPT, cpuIndex, gpuIndex }
    const load = async () => async () => ({ result, adapter: ADAPTER })
    await worldOf(t, 'max', { store, load }).source.run()
    return saved(store)
  }
  return { saved, measured }
}

test('a processor index that alone switches the shadows off is read at the next visits once a second visit found it so (#1720)', async (t) => {
  const { saved, measured } = visits(t)
  const first = createPageStore()
  assert.equal(await measured(5, 200, first), 5, 'the page’s own worlds read it')
  assert.equal(await measured(5, 200, first), 5, 'the same visit confirms nothing')
  assert.equal(await saved(), undefined, 'to confirm: the next visit opens as with nothing kept')
  assert.equal(await measured(5, 200), 5)
  assert.equal(await saved(), 5, 'confirmed: the third visit reads it')
  assert.equal(await measured(5, 200), 5)
  assert.equal(await saved(), 5, 'and stays so')
})

test('a second visit that finds the processor fast keeps what it found (#1720)', async (t) => {
  const { saved, measured } = visits(t)
  await measured(5, 200)
  await measured(60, 200)
  assert.equal(await saved(), 60)
})

test('a low processor index that decides nothing is kept at once (#1720)', async (t) => {
  const { saved, measured } = visits(t)
  await measured(5, null)
  assert.equal(await saved(), 5, 'no graphics index: no level read')
  await measured(4, 10)
  assert.equal(await saved(), 4, 'the graphics index as low')
})
