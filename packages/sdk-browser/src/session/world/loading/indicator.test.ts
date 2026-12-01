// The engine's loading indicator over a world's canvas (`indicator.ts`, `follow.ts`), in the
// stats panel's document under Node: the veil while the first image is to come, the step's count
// in figures, no timer, the compact line of a later load, a fault said, the
// page's words, nothing made off or without a document, and nothing left once nothing is waited
// for. Each test names the mutant that turns it
// red.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { FakeElement, findAll, installDocument } from '../../../modules/stats/panel/kit.fixture.ts'
import { families } from '../../host/families.ts'
import { mountLoading } from './indicator.ts'
import { worldLoadingOf } from './follow.ts'
import type { LoadingIndicatorOptions, WorldLoading } from './state.ts'
import { LOADING_WORDS } from './steps.ts'

/** The page: its body, a canvas in it laid out at 10, 20, 640 × 360, and the intervals running —
 *  none, ever: the indicator counts no time of its own. */
function page(t: TestContext) {
  const doc = installDocument()
  t.after(doc.restore)
  const canvas = Object.assign(new FakeElement('canvas'), {
    ...{ offsetLeft: 10, offsetTop: 20, offsetWidth: 640, offsetHeight: 360 },
    ownerDocument: { defaultView: {} },
  })
  Object.defineProperty(canvas, 'parentElement', { get: () => canvas.parent })
  doc.body.append(canvas)
  const timers = new Set<number>()
  let next = 0
  t.mock.method(globalThis, 'setInterval', () => (timers.add(++next), next))
  t.mock.method(globalThis, 'clearInterval', (id: number) => void timers.delete(id))
  const boxes = () => findAll(doc.body, (element) => element.className === 't3l')
  return {
    canvas: canvas as unknown as HTMLCanvasElement & FakeElement,
    body: doc.body,
    timers,
    boxes,
  }
}

/** A state of a world's loading: a step of the opening by default. */
const state = (over: Partial<WorldLoading> = {}): WorldLoading => ({
  ...{
    step: 'shadowPipelines',
    words: LOADING_WORDS.shadowPipelines,
    completed: null,
    total: null,
  },
  ...{ waiting: true, opening: true, fault: null, ...over },
})
const IDLE = state({ step: null, words: '', waiting: false, opening: false })
/** A world's loading on `canvas`, as its world makes it (`worldLoadingOf`), the indicator `option`
 *  asked: no frame drawn, its device asked and never granted. */
const followed = (canvas: HTMLCanvasElement, option?: LoadingIndicatorOptions) =>
  worldLoadingOf(
    { canvas, frames: { add: () => () => {} }, device: { ready: new Promise(() => {}) } },
    { loadingIndicator: option },
    undefined,
  )
const textOf = (box: FakeElement, className: string) =>
  findAll(box, (element) => element.className === className)[0]?.textContent

test('the veil over the canvas says the step, slides with no count, fills to its count said in figures, holds no timer, and is gone once nothing is waited for', (t) => {
  // Mutants: `show` keeps the elements when nothing is waited for; a timer of seconds waited.
  const { canvas, timers, boxes } = page(t)
  const shown = mountLoading(canvas, undefined)
  shown.show(state())
  const [box] = boxes()
  assert.equal(box.getAttribute('data-mode'), 'veil')
  assert.deepEqual([box.getAttribute('role'), box.getAttribute('aria-live')], ['status', 'polite'])
  assert.equal(textOf(box, 't3l-words'), 'Compiling the shadow programs')
  assert.equal(textOf(box, 't3l-count'), '', 'no count: no figure')
  assert.deepEqual(
    [box.style.left, box.style.top, box.style.width, box.style.height],
    ['10px', '20px', '640px', '360px'],
  )
  const bar = findAll(box, (element) => element.className === 't3l-bar')[0]
  assert.ok(bar.hasAttribute('data-indeterminate'))
  shown.show(state({ step: 'pages', words: LOADING_WORDS.pages, completed: 3, total: 12 }))
  assert.ok(!bar.hasAttribute('data-indeterminate'))
  assert.equal(bar.children[0].style.width, '25.0%')
  assert.equal(textOf(box, 't3l-count'), '3 / 12')
  assert.equal(timers.size, 0, 'no timer: no time counted up')
  shown.show(IDLE)
  assert.deepEqual([boxes().length, timers.size], [0, 0])
})

test('a later load is a line on the canvas’ lower edge, no veil and no timer; a fault stands with its words and code', (t) => {
  // Mutant: `modeOf` reads no `opening` — a later load raises the veil and its timer.
  const { canvas, timers, boxes } = page(t)
  const shown = mountLoading(canvas, undefined)
  shown.show(state({ step: 'models', words: LOADING_WORDS.models, opening: false }))
  assert.equal(boxes()[0].getAttribute('data-mode'), 'line')
  assert.equal(timers.size, 0)
  shown.show({ ...IDLE, fault: { code: 'WEBGPU_LOST', message: 'The device was lost' } })
  assert.equal(boxes()[0].getAttribute('data-mode'), 'fault')
  assert.equal(textOf(boxes()[0], 't3l-words'), 'The device was lost (WEBGPU_LOST)')
  assert.equal(timers.size, 0)
})

test('the page’s words stand for the steps and the fault it names, English for the rest', (t) => {
  // Mutant: `show` reads the state's English words alone.
  const { canvas, boxes } = page(t)
  const words = { shadowPipelines: 'Page words: shadows', fault: 'Page words: {code}' }
  const shown = mountLoading(canvas, words)
  shown.show(state({ completed: 2, total: 9 }))
  assert.equal(textOf(boxes()[0], 't3l-words'), 'Page words: shadows')
  assert.equal(textOf(boxes()[0], 't3l-count'), '2 / 9')
  shown.show({ ...IDLE, fault: { code: 'WEBGPU_LOST', message: 'The device was lost' } })
  assert.equal(textOf(boxes()[0], 't3l-words'), 'Page words: WEBGPU_LOST')
  shown.show(state({ step: 'textures', words: LOADING_WORDS.textures }))
  assert.equal(textOf(boxes()[0], 't3l-words'), 'Preparing the textures')
})

test('the world’s indicator is fetched and shown while it waits, and leaves nothing once closed', async (t) => {
  // Mutant: `followLoading` hears no change after its first — the closed world's veil stays.
  const { canvas, timers, boxes } = page(t)
  t.mock.method(families.loadingIndicator, 'load', async () => ({ mountLoading }))
  const loading = followed(canvas)
  await new Promise((done) => setImmediate(done))
  assert.equal(textOf(boxes()[0], 't3l-words'), LOADING_WORDS.device)
  loading.granted()
  assert.equal(textOf(boxes()[0], 't3l-words'), LOADING_WORDS.opening)
  loading.close()
  assert.deepEqual([boxes().length, timers.size], [0, 0])
})

test('off by its option, or on a canvas no document holds, nothing is fetched nor made', (t) => {
  // Mutant: `followLoading` reads neither the option nor the canvas' document.
  const { canvas, boxes } = page(t)
  const load = t.mock.method(families.loadingIndicator, 'load', async () => ({ mountLoading }))
  followed(canvas, false)
  const away = Object.assign(new FakeElement('canvas'), { ownerDocument: undefined })
  followed(away as unknown as HTMLCanvasElement, {})
  assert.deepEqual([load.mock.callCount(), boxes().length], [0, 0])
})

test('a canvas in no parent shows nothing', (t) => {
  // Mutant: `show` reads no parent — an element made with nowhere to stand.
  const { canvas, boxes, timers } = page(t)
  canvas.remove()
  mountLoading(canvas, undefined).show(state())
  assert.deepEqual([boxes().length, timers.size], [0, 0])
})

test('the count is hidden from a screen reader: it hears the steps, not each mesh', (t) => {
  // Mutant: the count left in the `aria-live` box — "1 / 420, 2 / 420…" said over the steps.
  const { canvas, boxes } = page(t)
  mountLoading(canvas, undefined).show(state())
  const [count] = findAll(boxes()[0], (element) => element.className === 't3l-count')
  assert.equal(count.getAttribute('aria-hidden'), 'true')
})

test('a step’s count is said in figures as soon as its total is known, a model’s bytes in megabytes', (t) => {
  // Mutant: the figures never written (the bar alone, as the dense chart showed).
  const { canvas, boxes } = page(t)
  const shown = mountLoading(canvas, undefined)
  const count = () => textOf(boxes()[0], 't3l-count')
  const meshes = { step: 'meshes', words: LOADING_WORDS.meshes } as const
  shown.show(state({ ...meshes, completed: 0, total: 420 }))
  assert.equal(count(), '0 / 420')
  shown.show(state({ ...meshes, completed: 12, total: 420 }))
  assert.equal(count(), '12 / 420')
  shown.show(state({ step: 'models', words: LOADING_WORDS.models, completed: 12.5e6, total: 8e7 }))
  assert.equal(count(), '12.5 / 80.0 MB')
})

test('it follows the canvas’ size while it stands, in every mode, and lets the observer go once nothing is shown', (t) => {
  // Mutant: no `ResizeObserver` — a band or a fault left at the canvas' old size.
  const { canvas, boxes } = page(t)
  const observers: { seen: () => void; on: unknown[]; off: boolean }[] = []
  class Observer {
    entry: (typeof observers)[number]
    constructor(seen: () => void) {
      this.entry = { seen, on: [], off: false }
      observers.push(this.entry)
    }
    observe(target: unknown) {
      this.entry.on.push(target)
    }
    disconnect() {
      this.entry.off = true
    }
  }
  const had = Object.getOwnPropertyDescriptor(globalThis, 'ResizeObserver')
  Object.defineProperty(globalThis, 'ResizeObserver', { configurable: true, value: Observer })
  t.after(() =>
    had
      ? Object.defineProperty(globalThis, 'ResizeObserver', had)
      : Reflect.deleteProperty(globalThis, 'ResizeObserver'),
  )
  const shown = mountLoading(canvas, undefined)
  shown.show(state({ step: 'models', words: LOADING_WORDS.models, opening: false }))
  assert.equal(observers.length, 1)
  assert.deepEqual(observers[0].on, [canvas])
  Object.assign(canvas, { offsetWidth: 800, offsetHeight: 450 })
  observers[0].seen()
  assert.deepEqual([boxes()[0].style.width, boxes()[0].style.height], ['800px', '450px'])
  shown.show({ ...IDLE, fault: { code: 'WEBGPU_LOST', message: 'The device was lost' } })
  assert.equal(observers.length, 1, 'one observer while it stands')
  shown.show(IDLE)
  assert.equal(observers[0].off, true, 'let go with its elements')
})

test('a page in JavaScript that gives `null` for the indicator gets the default one', async (t) => {
  // Mutant: `typeof null === 'object'` read as words — a TypeError out of `createWorld`.
  const { canvas, boxes } = page(t)
  t.mock.method(families.loadingIndicator, 'load', async () => ({ mountLoading }))
  const loading = followed(canvas, null as never)
  await new Promise((done) => setImmediate(done))
  assert.equal(textOf(boxes()[0], 't3l-words'), LOADING_WORDS.device)
  loading.close()
})
