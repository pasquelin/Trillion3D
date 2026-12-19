// The engine's loading indicator over a world's canvas (`indicator.ts`, `follow.ts`), in the
// stats panel's document under Node: the veil while the first image is to come, the step's count
// in figures, no timer, the compact line of a later load, a fault said, the
// page's words, nothing made off or without a document, and nothing left once nothing is waited
// for. Each test names the mutant that turns it
// red.
import test from 'node:test'
import assert from 'node:assert/strict'
import { FakeElement, findAll } from '../../../modules/stats/panel/kit.fixture.ts'
import { families } from '../../host/families.ts'
import { mountLoading } from './indicator.ts'
import { LOADING_STYLE } from './indicatorStyle.ts'
import { LOADING_WORDS } from './steps.ts'
import { turns } from '../../../../../../tests/kit/turns.ts'
import {
  IDLE,
  followed,
  page,
  shownIndicator,
  state,
  textOf,
  wordsOf,
} from './indicator.fixture.ts'
import { luminance } from '../../../../../math/src/color/luminance.fixture.ts'
import { srgbToLinear } from '../../../../../math/src/color/color.ts'

test('the veil over the canvas says the step, fills its bar to the share of the opening, says the step’s count in figures, holds no timer, and is gone once nothing is waited for', (t) => {
  // Mutants: `show` keeps the elements when nothing is waited for; a timer of seconds waited.
  const { canvas, timers, boxes } = page(t)
  const shown = mountLoading(canvas, wordsOf())
  shown.show(state())
  const [box] = boxes()
  assert.equal(box.getAttribute('data-mode'), 'veil')
  // The words announced from the element that holds them, in the shadow root: a live region on
  // the host alone leaves WebKit's reader in doubt over changes made inside it.
  const [group] = findAll(box, (element) => element.className === 't3l-box')
  const live = (element: FakeElement) => [
    element.getAttribute('role'),
    element.getAttribute('aria-live'),
  ]
  assert.deepEqual(live(group), ['status', 'polite'])
  assert.deepEqual(live(box), [null, null], 'one live region, not two saying each step twice')
  assert.equal(textOf(box, 't3l-words'), 'Compiling the shadow programs')
  assert.equal(textOf(box, 't3l-count'), '', 'no count: no figure')
  assert.deepEqual(
    [box.style.left, box.style.top, box.style.width, box.style.height],
    ['10px', '20px', '640px', '360px'],
  )
  // Each edge written `!important`, over the `all:initial!important` it replaces: a page's
  // `div { width: 100% !important }` resizes the veil otherwise.
  const edges = ['left', 'top', 'width', 'height'].map((edge) => box.priorities.get(edge))
  assert.deepEqual(edges, ['important', 'important', 'important', 'important'])
  // The veil's bar is the whole opening's (`progress`), never sliding: a step's count is said in
  // figures beside it.
  const bar = findAll(box, (element) => element.className === 't3l-bar')[0]
  assert.ok(!bar.hasAttribute('data-indeterminate'))
  assert.equal(bar.children[0].style.width, '0.0%')
  shown.show(
    state({ step: 'pages', words: LOADING_WORDS.pages, completed: 3, total: 12, progress: 0.7 }),
  )
  assert.equal(bar.children[0].style.width, '70.0%')
  assert.equal(textOf(box, 't3l-count'), '3 / 12')
  assert.equal(timers.size, 0, 'no timer: no time counted up')
  shown.show(IDLE)
  assert.deepEqual([boxes().length, timers.size], [0, 0])
})

test('a later load is a line on the canvas’ lower edge, no veil and no timer; a fault stands with its words and code', (t) => {
  // Mutant: `modeOf` reads no `opening` — a later load raises the veil and its timer.
  const { canvas, timers, boxes } = page(t)
  const shown = mountLoading(canvas, wordsOf())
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
  const shown = mountLoading(canvas, wordsOf(words))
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
  const { timers, boxes, loading, said } = await shownIndicator(t)
  assert.equal(await said(), LOADING_WORDS.device)
  loading.granted()
  assert.equal(await said(), LOADING_WORDS.opening)
  loading.close()
  await turns(1)
  assert.deepEqual([boxes().length, timers.size], [0, 0])
})

test('the changes of one task are written once, at its end: the canvas laid out once, not at each', async (t) => {
  // Mutant: `followLoading` writes each change as it comes — a hundred thousand instances counted
  // in one task laid the page out a hundred thousand times.
  const { canvas, loading, said } = await shownIndicator(t)
  let read = 0
  Object.defineProperty(canvas, 'offsetLeft', { get: () => (read++, 10) })
  let heard = 0
  loading.listen(() => heard++)
  loading.granted()
  for (let at = 0; at < 50; at++) {
    loading.noted('preparation', 'Reading the cache', { phase: 'manifest' })
    loading.noted('opening', 'Opening the view')
  }
  assert.ok(heard > 50, `the loading changed ${heard} times`)
  assert.equal(read, 0, 'nothing written before the task ends')
  await said()
  assert.equal(read, 1)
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
  mountLoading(canvas, wordsOf()).show(state())
  assert.deepEqual([boxes().length, timers.size], [0, 0])
})

test('the count is hidden from a screen reader: it hears the steps, not each mesh', (t) => {
  // Mutant: the count left in the `aria-live` box — "1 / 420, 2 / 420…" said over the steps.
  const { canvas, boxes } = page(t)
  mountLoading(canvas, wordsOf()).show(state())
  const [count] = findAll(boxes()[0], (element) => element.className === 't3l-count')
  assert.equal(count.getAttribute('aria-hidden'), 'true')
})

/** A colour `#rrggbb` or `rgba(r,g,b,a)` of the stylesheet: its channels 0–255 and its alpha. */
function colourOf(text: string) {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(text)
  if (hex) return { rgb: hex.slice(1).map((pair) => parseInt(pair, 16)), alpha: 1 }
  const [r, g, b, alpha] = /rgba\(([^)]*)\)/.exec(text)![1].split(',').map(Number)
  return { rgb: [r, g, b], alpha }
}

/** The WCAG contrast ratio of two opaque colours, by their relative luminance. */
function contrast(a: number[], b: number[]) {
  const relative = (rgb: number[]) => {
    const [r, g, b] = rgb.map((c) => srgbToLinear(c / 255))
    return luminance(r, g, b)
  }
  const [hi, lo] = [relative(a), relative(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

test('no rule of the page reaches the indicator: its words, count and bar stand together in its own shadow root', (t) => {
  // Mutants: the elements appended in the page's tree, where a page's
  // `p { position: absolute; top: 0; color: … }` for its credit line — or any rule outranking one
  // class — pulls the step's words to the canvas' top edge in the page's colour, far from the bar;
  // the box styled by a class a page's `div` rule can outweigh; the words below the bar.
  const { canvas, body, boxes } = page(t)
  mountLoading(canvas, wordsOf()).show(state())
  const [box] = boxes()
  assert.deepEqual(
    body.children.map((element) => element.tagName),
    ['canvas', 'div'],
    'the box is the one element the page’s tree gets',
  )
  assert.equal(box.children.length, 0, 'nothing of the indicator in the page’s tree')
  const shadow = box.shadowRoot
  assert.ok(shadow, 'its elements in a shadow root of the box')
  assert.deepEqual(
    shadow.children.map((element) => element.tagName),
    ['style', 'div'],
  )
  const [style, group] = shadow.children
  assert.equal(style.textContent, LOADING_STYLE)
  assert.equal(group.className, 't3l-box')
  assert.deepEqual(
    group.children.map((element) => element.className),
    ['t3l-head', 't3l-count', 't3l-bar'],
    'the words above the count above the bar, one group',
  )
  assert.deepEqual(
    group.children[0].children.map((element) => element.className),
    ['t3l-words', 't3l-share'],
    'the share of the opening beside the words',
  )
  // The group centred, words and bar together; the box placed inline from the initial values, each
  // `!important`: no page rule moves it, lends it a margin, a colour or a font.
  assert.match(
    LOADING_STYLE,
    /\.t3l-box\{[^}]*flex-direction:column;align-items:center;justify-content:center/,
  )
  assert.match(
    String(box.style.cssText),
    /^all:initial!important;[^']*position:absolute!important;/,
  )
  // Words that read: an explicit size and colour, against the veil laid over a white image.
  const rule = /\.t3l-box\{([^}]*)\}/.exec(LOADING_STYLE)![1]
  const fontPx = Number(/font:(\d+)px/.exec(rule)![1])
  assert.ok(fontPx >= 13, `${fontPx}px`)
  const ink = colourOf(/;color:([^;]+);/.exec(rule)![1]).rgb
  const veil = colourOf(/data-mode=veil\][^{]*\{background:([^}]+)\}/.exec(LOADING_STYLE)![1])
  const over = veil.rgb.map((c) => c * veil.alpha + 255 * (1 - veil.alpha))
  assert.ok(contrast(ink, over) >= 4.5, `contrast ${contrast(ink, over).toFixed(2)}`)
})

test('a step’s count is said in figures as soon as its total is known, a model’s bytes in megabytes', (t) => {
  // Mutant: the figures never written (the bar alone, as the dense chart showed).
  const { canvas, boxes } = page(t)
  const shown = mountLoading(canvas, wordsOf())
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
  const shown = mountLoading(canvas, wordsOf())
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
  const { loading, said } = await shownIndicator(t, null as never)
  assert.equal(await said(), LOADING_WORDS.device)
  loading.close()
})

test('the box keeps the page’s hiding, none of its pseudo-elements, and reads its writing direction', (t) => {
  // Mutants: `all:initial` alone forces `visibility: visible` — a panel the page hides with
  // `visibility: hidden` keeps its veil —; a page's `div::before { content: '•' }` drawn into the
  // box; the line's words held off the left edge whatever the direction, against an
  // `<html dir=rtl>` page's start.
  const { canvas, boxes } = page(t)
  mountLoading(canvas, wordsOf()).show(state())
  assert.match(
    String(boxes()[0].style.cssText),
    /^all:initial!important;visibility:inherit!important;/,
  )
  assert.ok(LOADING_STYLE.includes(':host::before,:host::after{content:none!important}'))
  const line = /:host\(\[data-mode=line\]\) \.t3l-words,[^{]*\{([^}]*)\}/.exec(LOADING_STYLE)![1]
  assert.match(line, /margin:0 0 \.4em;margin-inline-start:\.6em/)
})

test('where the browser constructs stylesheets, every indicator adopts one shared sheet: a page’s strict style policy blocks no `<style>` of it', (t) => {
  // Mutants: an inline `<style>` alone, which a `style-src` without 'unsafe-inline' blocks — the
  // veil in the browser's defaults —; a sheet made per indicator.
  class Sheet {
    text = ''
    replaceSync(text: string) {
      this.text = text
    }
  }
  const had = Object.getOwnPropertyDescriptor(globalThis, 'CSSStyleSheet')
  Object.defineProperty(globalThis, 'CSSStyleSheet', { configurable: true, value: Sheet })
  t.after(() =>
    had
      ? Object.defineProperty(globalThis, 'CSSStyleSheet', had)
      : Reflect.deleteProperty(globalThis, 'CSSStyleSheet'),
  )
  const { canvas, boxes } = page(t)
  mountLoading(canvas, wordsOf()).show(state())
  mountLoading(canvas, wordsOf()).show(state())
  const roots = boxes().map(
    (box) => box.shadowRoot as FakeElement & { adoptedStyleSheets: Sheet[] },
  )
  assert.equal(roots.length, 2)
  for (const root of roots) {
    assert.deepEqual(
      root.children.map((element) => element.tagName),
      ['div'],
      'no <style>',
    )
    assert.equal(root.adoptedStyleSheets.length, 1)
    assert.equal(root.adoptedStyleSheets[0].text, LOADING_STYLE)
  }
  assert.equal(roots[0].adoptedStyleSheets[0], roots[1].adoptedStyleSheets[0], 'one sheet shared')
})

test('the veil says the share of the whole opening beside the words, in the page’s figures, its bar filled to it; a later load and a fault say none', (t) => {
  // Mutants: the share rounded — `99.6 %` said `100 %` before the first image; written in English
  // figures on a French page; left standing over a later load's line, whose bar is its step's.
  const { canvas, boxes } = page(t)
  const shown = mountLoading(canvas, wordsOf())
  const share = () => textOf(boxes()[0], 't3l-share')
  const fill = () => findAll(boxes()[0], (element) => element.className === 't3l-fill')[0]
  shown.show(state({ progress: 0.426 }))
  assert.equal(share(), '42%')
  assert.equal(fill().style.width, '42.6%')
  shown.show(state({ progress: 0.996 }))
  assert.equal(share(), '99%', 'never the whole before the first image')
  ;(globalThis.document.documentElement as { lang: string }).lang = 'fr'
  shown.show(state({ progress: 0.5 }))
  assert.equal(share(), new Intl.NumberFormat('fr', { style: 'percent' }).format(0.5))
  assert.match(share()!, /^50\s%$/u, 'the page’s language: a space before the sign in French')
  shown.show(state({ progress: 1, opening: false, completed: 1, total: 4 }))
  assert.equal(boxes()[0].getAttribute('data-mode'), 'line')
  assert.equal(share(), '', 'a later load says no share of an opening over')
  assert.equal(fill().style.width, '25.0%', 'its bar is its step’s count')
  shown.show({ ...IDLE, progress: 0.3, fault: { code: 'WEBGPU_LOST', message: 'lost' } })
  assert.equal(share(), '')
})
