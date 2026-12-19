import { fill, make, put, setAttr } from '../../../modules/stats/panel/engine.ts'
import { LOADING_STYLE } from './indicatorStyle.ts'
import type { LoadingWords, WorldLoading } from './state.ts'

/** The indicator's word of a key, by step id or `fault`, in the page's language where it gives
 *  one, read as the indicator writes (`follow.ts`, `loadingWord`); none, English. */
type Words = (key: keyof LoadingWords) => string | undefined

/** The indicator's own English words beside the steps': a fault. */
const ENGLISH = { fault: '{message} ({code})' } as const

/** How the indicator shows `state`: a veil while the first image is to come, a line on the
 *  canvas' lower edge for a later load, the fault left standing; `null`, nothing. */
function modeOf(state: WorldLoading) {
  if (state.fault) return 'fault'
  if (!state.waiting) return null
  return state.opening ? 'veil' : 'line'
}

/** The box's own placement, inline and `!important` over every rule of the page: from the
 *  initial values, so a page's rule for a `div` neither moves it nor lends it a margin, a colour
 *  or a font; hidden with the page's `visibility: hidden` around it, which `all:initial` alone
 *  would show; laid out of the page's flow, never taking a pointer. `place` writes its edges. */
const BOX_STYLE =
  'all:initial!important;visibility:inherit!important;position:absolute!important;' +
  'z-index:1!important;display:block!important;pointer-events:none!important'

/** The stylesheet every indicator's shadow root adopts, made once where the browser constructs
 *  sheets: a page whose style policy blocks inline styles blocks no adopted sheet. Made again
 *  should the constructor change (a test's). */
let shared: CSSStyleSheet | undefined
function sharedSheet() {
  const Sheet = globalThis.CSSStyleSheet as typeof CSSStyleSheet | undefined
  if (!Sheet || !('replaceSync' in Sheet.prototype)) return undefined
  if (!(shared instanceof Sheet)) {
    shared = new Sheet()
    shared.replaceSync(LOADING_STYLE)
  }
  return shared
}

/** The indicator's elements, in `parent`, the canvas' own: a box and, in its shadow root —
 *  which no selector of the page reaches, so a page's `p` rule for its credit line never pulls
 *  the words away from the bar —, its stylesheet (adopted, else a `<style>`) and one group whose
 *  words a screen reader hears as they change: the step's words and, beside them, the share of the
 *  opening done, its count in figures — both hidden from the reader, or it would say each mesh
 *  over the steps — and its bar. */
function build(parent: HTMLElement) {
  const root = make('div', 't3l'),
    group = make('div', 't3l-box'),
    head = make('div', 't3l-head'),
    words = make('p', 't3l-words'),
    share = make('span', 't3l-share'),
    count = make('p', 't3l-count'),
    bar = make('div', 't3l-bar'),
    fillBar = make('i', 't3l-fill')
  root.style.cssText = BOX_STYLE
  group.setAttribute('role', 'status')
  group.setAttribute('aria-live', 'polite')
  bar.setAttribute('aria-hidden', 'true')
  count.setAttribute('aria-hidden', 'true')
  share.setAttribute('aria-hidden', 'true')
  bar.append(fillBar)
  head.append(words, share)
  group.append(head, count, bar)
  const shadow = root.attachShadow({ mode: 'open' }),
    sheet = sharedSheet()
  if (sheet) shadow.adoptedStyleSheets = [sheet]
  else shadow.append(make('style', '', LOADING_STYLE))
  shadow.append(group)
  parent.append(root)
  return { root, words, share, count, bar, fillBar }
}
type Parts = ReturnType<typeof build>

/** Lays `root` over `canvas`' box, as the canvas stands in its parent: one write an edge, only
 *  when it moved, `!important` as the `all:initial!important` it replaces, or a page's
 *  `!important` rule would move it. */
function place(root: HTMLElement, canvas: HTMLCanvasElement) {
  const box = {
    left: canvas.offsetLeft,
    top: canvas.offsetTop,
    width: canvas.offsetWidth,
    height: canvas.offsetHeight,
  }
  for (const edge of ['left', 'top', 'width', 'height'] as const) {
    const px = `${Math.round(box[edge] || 0)}px`
    if (root.style.getPropertyValue(edge) !== px) root.style.setProperty(edge, px, 'important')
  }
}

/** The bar: the veil's filled to the share of the opening done (`progress`); a later load's to its
 *  step's count, sliding where it counts nothing. */
function writeBar({ bar, fillBar }: Parts, state: WorldLoading, veil: boolean) {
  const { completed, total } = state
  const done = veil
    ? state.progress
    : completed !== null && total !== null && total > 0
      ? completed / total
      : null
  bar.toggleAttribute('data-indeterminate', done === null)
  const width = done === null ? '' : `${Math.min(100, 100 * done).toFixed(1)}%`
  if (fillBar.style.width !== width) fillBar.style.width = width
}

/** One percent format per language, made once; the browser's own for one it does not know. */
const PERCENTS = new Map<string | undefined, Intl.NumberFormat>()
function percentFormat(locale: string | undefined) {
  let found = PERCENTS.get(locale)
  if (!found) {
    const style = { style: 'percent', maximumFractionDigits: 0 } as const
    try {
      found = new Intl.NumberFormat(locale, style)
    } catch {
      found = new Intl.NumberFormat(undefined, style)
    }
    PERCENTS.set(locale, found)
  }
  return found
}

/** The share of the opening done in whole percents, in the figures of the page's language
 *  (`lang`, else the browser's): cut down, never rounded up, so it says the whole only at the
 *  first image — `99.6 %` done is `99 %`. */
function percentOf(progress: number) {
  const whole = progress >= 1 ? 100 : Math.min(99, Math.floor(progress * 100 + 1e-9))
  const locale = globalThis.document?.documentElement?.lang || undefined
  return percentFormat(locale).format(whole / 100)
}

/** Bytes in megabytes, one decimal: a model's count. */
const megabytes = (bytes: number) => (bytes / 1e6).toFixed(1)

/** A step's count in figures — `12 / 420`, a model's bytes in megabytes —; empty where the step
 *  counts nothing. The share beside the words is the whole opening's (`percentOf`), never a step's. */
function countOf({ step, completed, total }: WorldLoading) {
  if (completed === null || total === null || total <= 0) return ''
  return step === 'models'
    ? `${megabytes(completed)} / ${megabytes(total)} MB`
    : `${completed} / ${total}`
}

/**
 * The engine's loading indicator over `canvas` (`follow.ts`): `show` writes what a world's
 * loading says (`WorldLoading`) — the elements made when something is to be shown, written at
 * each change — the step's words, the share of the opening done beside them (`percentOf`) and the
 * bar filled to it while the veil stands, the step's count in figures (`countOf`) —, and taken away once
 * nothing is. It counts no time of its own and holds no timer. Its words are the page's (`words`,
 * read at each write) by step id, English where it gives none. It stands in the canvas' parent, laid over the canvas'
 * box, which it follows as it is resized while it stands (a `ResizeObserver`, let go with its
 * elements: no polling); a canvas in no parent shows nothing.
 */
export function mountLoading(canvas: HTMLCanvasElement, words: Words) {
  let parts: Parts | null = null,
    sized: ResizeObserver | undefined
  return {
    show(state: WorldLoading) {
      const mode = modeOf(state),
        parent = canvas.parentElement
      if (!mode || !parent) {
        sized?.disconnect()
        sized = undefined
        parts?.root.remove()
        parts = null
        return
      }
      if (!parts) {
        parts = build(parent)
        const Observer = globalThis.ResizeObserver
        if (Observer) {
          sized = new Observer(() => parts && place(parts.root, canvas))
          sized.observe(canvas)
        }
      }
      // The canvas' box read before this change's writes: one layout, never forced between them.
      place(parts.root, canvas)
      setAttr(parts.root, 'data-mode', mode)
      const { fault, step } = state
      const said = fault
        ? fill(words('fault') ?? ENGLISH.fault, { code: fault.code, message: fault.message })
        : (step && words(step)) || state.words
      put(parts.words, said)
      put(parts.share, mode === 'veil' ? percentOf(state.progress) : '')
      put(parts.count, fault ? '' : countOf(state))
      writeBar(parts, state, mode === 'veil')
    },
  }
}

/** The indicator `mountLoading` makes. */
export type LoadingIndicator = ReturnType<typeof mountLoading>
