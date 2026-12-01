import { fill, make, put, setAttr } from '../../../modules/stats/panel/engine.ts'
import { LOADING_STYLE } from './indicatorStyle.ts'
import type { LoadingIndicatorOptions, WorldLoading } from './state.ts'

/** The words a page gives the indicator, by step id, `seconds` and `fault`. */
type Words = Exclude<LoadingIndicatorOptions, boolean>['words']

/** The indicator's own English words beside the steps': the seconds waited, a fault. */
const ENGLISH = { seconds: '{seconds} s', fault: '{message} ({code})' } as const

/** How often the seconds waited are written, ms: once a second, while the veil stands. */
const TICK_MS = 1000

/** How the indicator shows `state`: a veil while the first image is to come, a line on the
 *  canvas' lower edge for a later load, the fault left standing; `null`, nothing. */
function modeOf(state: WorldLoading) {
  if (state.fault) return 'fault'
  if (!state.waiting) return null
  return state.opening ? 'veil' : 'line'
}

/** The indicator's elements, in `parent`, the canvas' own: a box whose words a screen reader
 *  hears as they change, the step's words, its bar and the seconds waited — hidden from it, or it
 *  would say each second over the steps. */
function build(parent: HTMLElement) {
  const root = make('div', 't3l'),
    style = make('style'),
    words = make('p', 't3l-words'),
    bar = make('div', 't3l-bar'),
    fillBar = make('i'),
    time = make('p', 't3l-time')
  style.textContent = LOADING_STYLE
  root.setAttribute('role', 'status')
  root.setAttribute('aria-live', 'polite')
  bar.setAttribute('aria-hidden', 'true')
  time.setAttribute('aria-hidden', 'true')
  bar.append(fillBar)
  root.append(style, words, bar, time)
  parent.append(root)
  return { root, words, bar, fillBar, time }
}
type Parts = ReturnType<typeof build>

/** Lays `root` over `canvas`' box, as the canvas stands in its parent: one write an edge, only
 *  when it moved. */
function place(root: HTMLElement, canvas: HTMLCanvasElement) {
  const box = {
    left: canvas.offsetLeft,
    top: canvas.offsetTop,
    width: canvas.offsetWidth,
    height: canvas.offsetHeight,
  }
  for (const edge of ['left', 'top', 'width', 'height'] as const) {
    const px = `${Math.round(box[edge] || 0)}px`
    if (root.style[edge] !== px) root.style[edge] = px
  }
}

/** The bar of a step: filled to its count, or sliding where it counts nothing. */
function writeBar({ bar, fillBar }: Parts, { completed, total }: WorldLoading) {
  const counted = completed !== null && total !== null && total > 0
  bar.toggleAttribute('data-indeterminate', !counted)
  const width = counted ? `${Math.min(100, (100 * completed) / total).toFixed(1)}%` : ''
  if (fillBar.style.width !== width) fillBar.style.width = width
}

/**
 * The engine's loading indicator over `canvas` (`follow.ts`): `show` writes what a world's
 * loading says (`WorldLoading`) — the elements made when something is to be shown, written at
 * each change, and taken away with the one timer of the seconds waited (counted from `since`, ms)
 * once nothing is. Its words are the page's (`words`) by step id, English where it gives none.
 * It stands in the canvas' parent, laid over the canvas' box, which it follows as it is resized
 * while it stands (a `ResizeObserver`, let go with its elements: no polling); a canvas in no parent
 * shows nothing.
 */
export function mountLoading(canvas: HTMLCanvasElement, words: Words, since: number) {
  let parts: Parts | null = null,
    timer: ReturnType<typeof setInterval> | undefined,
    sized: ResizeObserver | undefined
  const count = ({ time }: Parts) => {
    const seconds = Math.floor((performance.now() - since) / 1000)
    put(time, fill(words?.seconds ?? ENGLISH.seconds, { seconds }))
  }
  const tick = () => {
    if (!parts) return
    place(parts.root, canvas)
    count(parts)
  }
  const stop = () => {
    if (timer !== undefined) clearInterval(timer)
    timer = undefined
  }
  return {
    show(state: WorldLoading) {
      const mode = modeOf(state),
        parent = canvas.parentElement
      if (!mode || !parent) {
        stop()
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
        ? fill(words?.fault ?? ENGLISH.fault, { code: fault.code, message: fault.message })
        : (step && words?.[step]) || state.words
      put(parts.words, said)
      writeBar(parts, state)
      if (mode !== 'veil') stop()
      else timer ??= setInterval(tick, TICK_MS)
      count(parts)
    },
  }
}

/** The indicator `mountLoading` makes. */
export type LoadingIndicator = ReturnType<typeof mountLoading>
