// A world's loading (`state.ts`): each step as its session's opening notes it, the first image
// awaited past its models and its pages, a later load, a fault, a headless world, and nothing kept
// once closed. Each test names the mutant that turns it red.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { FrameMetrics } from '../../../../../sdk-core/src/contracts/metrics.ts'
import { createWorldLoading, type WorldLoading } from './state.ts'
import { LOADING_WORDS } from './steps.ts'
import { watchOpening } from '../../openWatch.ts'

/** A drawing world's loading, its frames' hook kept to be called, every state it told kept; `inputs`,
 *  the fields its first image waits for and its clock. */
function drawing(inputs: { fields?: () => number; now?: () => number } = {}) {
  const hooks = new Set<(frame: { metrics: FrameMetrics }) => void>()
  const onFrame = (hook: (frame: { metrics: FrameMetrics }) => void) => (
    hooks.add(hook),
    () => void hooks.delete(hook)
  )
  const loading = createWorldLoading({ draws: true, onFrame, ...inputs })
  const told: WorldLoading[] = []
  loading.listen((state) => told.push(state))
  /** A frame drawn with `verdict`, `flying` pages in flight. */
  const frame = (verdict: string, flying = 0) => {
    const metrics = { frameVerdict: verdict, pagesLoading: flying, pageLoads: 5 } as FrameMetrics
    for (const hook of [...hooks]) hook({ metrics })
  }
  return { loading, told, frame, hooks }
}

test('each step is the one the session notes: the device, the cache, each named GPU step, its cut', () => {
  // Mutant: `stepOfNote` names every note `opening` — the GPU steps read as one.
  const { loading, told } = drawing()
  assert.equal(loading.read().step, 'device')
  assert.deepEqual([loading.read().waiting, loading.read().opening], [true, true])
  loading.granted()
  assert.equal(loading.read().step, 'opening')
  // The session's own watch tells each note, as `diagnose` says it, until it opened.
  const watch = watchOpening('cube', 60_000, loading.noted)
  watch.note('preparation', 'Reading the cache', { phase: 'manifest', completed: 0, total: 1 })
  assert.deepEqual([loading.read().step, loading.read().words], ['cache', 'Reading the cache'])
  watch.note('capability', 'WebGPU device granted')
  assert.equal(loading.read().step, 'cache', 'a note that names no step moves none')
  watch.note('engine-preparation-step', 'shadow pipelines', { kind: 'preparation' })
  assert.equal(loading.read().step, 'shadowPipelines')
  watch.note('engine-preparation-step', 'GPU cut: pack, at 0.0 s')
  assert.equal(loading.read().step, 'gpuCut')
  watch.note('engine-preparation-step', 'programs of the first image')
  assert.equal(loading.read().words, 'Compiling the programs of the first image')
  watch.note('preparation', 'pages', { phase: 'pages', completed: 3, total: 8 })
  assert.deepEqual([loading.read().completed, loading.read().total], [3, 8])
  watch.done()
  watch.note('engine-preparation-step', 'textures')
  assert.equal(loading.read().step, 'pages', 'an opening done tells nothing more')
  assert.ok(told.every(Object.isFrozen), 'each state told is a frozen snapshot')
})

test('the veil is not lifted while a model loads, nor while the first view’s pages come, and is at the first image shown', () => {
  // Mutant: the first image is taken as shown at any frame, loads and pages in flight or not.
  const { loading, frame, hooks } = drawing()
  loading.granted()
  const load = loading.started()
  load.progress({ phase: 'bytes', completed: 40, total: 100 })
  assert.deepEqual(
    [loading.read().step, loading.read().completed, loading.read().total],
    ['models', 40, 100],
  )
  frame('drawn')
  assert.equal(loading.read().step, 'models', 'a model still loading keeps the veil')
  load.ended()
  frame('drawn', 3)
  assert.deepEqual([loading.read().step, loading.read().total], ['pages', 8])
  frame('withheld')
  assert.equal(loading.read().step, 'image', 'an image drawn and not shown is still awaited')
  frame('drawn')
  assert.deepEqual(loading.read(), {
    ...{ step: null, words: '', completed: null, total: null },
    ...{ waiting: false, opening: false, fault: null },
  })
  assert.equal(hooks.size, 0, 'no frame is heard once the first image is shown')
})

test('a load begun after the first image is waited for alone, the image left: no opening', () => {
  // Mutant: `standing` takes every wait for the opening — a later load would raise the veil.
  const { loading, frame } = drawing()
  loading.granted()
  frame('drawn')
  const load = loading.started()
  assert.deepEqual(
    [loading.read().step, loading.read().waiting, loading.read().opening],
    ['models', true, false],
  )
  load.ended()
  assert.equal(loading.read().waiting, false)
})

test('a fault that stops the opening is said by its code and words, and a new opening takes it away', () => {
  // Mutant: `failed` keeps nothing — the fault never reaches `world.loading`.
  const { loading } = drawing()
  loading.granted()
  loading.failed({ code: 'WEBGPU_LOST', message: 'The device was lost' })
  assert.deepEqual(loading.read().fault, { code: 'WEBGPU_LOST', message: 'The device was lost' })
  assert.equal(loading.read().waiting, false)
  loading.noted('preparation', 'Reading the cache', { phase: 'manifest' })
  assert.deepEqual([loading.read().fault, loading.read().step], [null, 'cache'])
})

test('a headless world waits for no image, its loads followed all the same, and hears no frame', () => {
  // Mutant: `draws` is not read — a headless world would wait for a device and an image forever.
  let heard = 0
  const loading = createWorldLoading({ draws: false, onFrame: () => (heard++, () => {}) })
  assert.equal(loading.read().waiting, false)
  const load = loading.started()
  assert.deepEqual([loading.read().step, loading.read().opening], ['models', false])
  load.ended()
  assert.equal(heard, 0)
})

test('closed with its world, it tells it stands idle, then holds no listener and no frame hook', () => {
  // Mutant: `close` leaves the frame hook — a disposed world would keep hearing frames.
  const { loading, told, hooks } = drawing()
  loading.close()
  assert.equal(told.at(-1)?.waiting, false)
  assert.equal(hooks.size, 0)
  loading.granted()
  assert.equal(told.length, 1, 'nothing more is told')
})

test('the meshes a world prepares before its session opens are said with their count, then the opening', () => {
  // Mutant: `stepOfNote` reads no `contents` note — the cut of the meshes made by code stays on
  // "Opening the view", with no count.
  const { loading } = drawing()
  loading.granted()
  loading.noted('contents', 'Preparing the meshes', { completed: 0, total: 300 })
  assert.deepEqual(
    [loading.read().step, loading.read().words, loading.read().completed, loading.read().total],
    ['meshes', LOADING_WORDS.meshes, 0, 300],
  )
  loading.noted('contents', 'Preparing the meshes', { completed: 300, total: 300 })
  assert.deepEqual([loading.read().completed, loading.read().total], [300, 300])
  // The session about to open on them: its code fetched, nothing noted of it yet.
  loading.noted('opening', 'Opening the view')
  assert.deepEqual([loading.read().step, loading.read().total], ['opening', null])
})

test('the run-time fields the first image waits for are said built of waited for, read at a person’s pace, forward only, to their total', () => {
  // Mutants: the fields read at each frame; the count read as the fields waited for now alone
  // (`total - waits`), which steps back when a field is asked; no `fields` step.
  let waits = 3,
    reads = 0,
    at = 0
  const fields = () => (reads++, waits)
  const { loading, frame, hooks } = drawing({ fields, now: () => at })
  loading.granted()
  const count = () => [loading.read().step, loading.read().completed, loading.read().total]
  frame('withheld')
  assert.deepEqual(count(), ['fields', 0, 3])
  assert.equal(loading.read().words, LOADING_WORDS.fields)
  at = 100
  waits = 1
  frame('withheld')
  assert.deepEqual([reads, ...count()], [1, 'fields', 0, 3], 'not read again within its pace')
  at = 300
  frame('withheld')
  assert.deepEqual(count(), ['fields', 2, 3])
  at = 600
  waits = 2 // a field asked meanwhile
  frame('withheld')
  assert.deepEqual(count(), ['fields', 2, 4], 'the count never steps back')
  at = 900
  frame('withheld', 3)
  assert.deepEqual([reads, loading.read().step], [3, 'pages'], 'pages in flight: no field read')
  at = 1200
  waits = 0
  frame('withheld')
  assert.deepEqual(count(), ['fields', 4, 4], 'it ends at its total')
  at = 1500
  frame('withheld')
  assert.deepEqual(count(), ['image', null, null], 'none waited for: the image')
  at = 1800
  frame('drawn')
  assert.equal(hooks.size, 0)
  at = 2100
  frame('drawn')
  assert.equal(reads, 6, 'nothing read once the first image is shown')
})
