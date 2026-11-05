import type { StatsUnitKind } from '../../../../../sdk-core/src/modules/stats/counters.ts'
import type { StatsDetail, StatsRow } from '../../../../../sdk-core/src/modules/stats/report.ts'
import { BUDGET_COLOUR, CPU_COLOUR, GPU_COLOUR } from './style.ts'

/** An element of `tag` with `className`, its text `text`. */
export function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text) element.textContent = text
  return element
}

/** The pen of `canvas`, sized to `width` by `height` and cleared; none where it gives none. */
export function clearedPen(canvas: HTMLCanvasElement, width: number, height: number) {
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  const pen = canvas.getContext('2d')
  pen?.clearRect(0, 0, width, height)
  return pen
}

/** Writes `text` only when it changed: the panel never relays out for an equal number. */
export function put(element: Node, text: string) {
  if (element.textContent !== text) element.textContent = text
}

/** Sets `element`'s class only when it changed. */
export function setClass(element: Element, className: string) {
  if (element.className !== className) element.className = className
}

/** Sets `element`'s attribute `name` to `value` only when it changed. */
export function setAttr(element: Element, name: string, value: string) {
  if (element.getAttribute(name) !== value) element.setAttribute(name, value)
}

/** Sets `element`'s `title` only when it changed; an empty title removes the attribute, so a row
 *  without a hint never keeps another's. */
export function setTitle(element: HTMLElement, title: string) {
  if (element.getAttribute('title') === (title || null)) return
  if (title) element.setAttribute('title', title)
  else element.removeAttribute('title')
}

/** `fps` and `ms` coloured against the budget: green within it, orange within two, red beyond. */
export function tone(frameMs: number | null, budgetMs: number) {
  if (frameMs == null) return ''
  if (frameMs <= budgetMs + 0.05) return 't3s-ok'
  if (frameMs <= budgetMs * 2 + 0.05) return 't3s-warn'
  return 't3s-bad'
}

const DIGITS: Record<StatsUnitKind, number> = { ms: 2, MiB: 1, count: 0, '%': 0 }

/** The unit's text by kind; a count has none. */
export const UNIT_TEXT: Record<StatsUnitKind, string> = {
  ms: 'ms',
  MiB: 'MiB',
  count: '',
  '%': '%',
}

/** One number format per language, made once; the browser's own for a language it does not know. */
const FORMATS = new Map<string | undefined, Intl.NumberFormat>()
const formatOf = (locale: string | undefined) => {
  let found = FORMATS.get(locale)
  if (!found) {
    try {
      found = new Intl.NumberFormat(locale)
    } catch {
      found = new Intl.NumberFormat()
    }
    FORMATS.set(locale, found)
  }
  return found
}

/** A value as the panel shows it: `—` when it was not measured; a count is grouped with the
 *  separators of `locale` (the page's language, the browser's when absent or unknown). */
export function format(value: number | null, unit: StatsUnitKind, locale?: string) {
  if (value == null || Number.isNaN(value)) return '—'
  if (unit !== 'count') return value.toFixed(DIGITS[unit])
  return formatOf(locale).format(Math.round(value))
}

/** `template` with each `{name}` it holds replaced by `values[name]`; a name `values` lacks is
 *  left as written. */
export const fill = (template: string, values: Readonly<Record<string, string | number>>) =>
  template.replace(/\{(\w+)\}/g, (all, name: string) =>
    name in values ? String(values[name]) : all,
  )

/** A legend: one swatch of colour (a CSS background) and its text per entry, its hint, when it has
 *  one, its title; of `className` beside `t3s-legend`. */
export function makeKeys(
  entries: readonly (readonly [colour: string, text: string | Text, hint?: string])[],
  className = '',
) {
  const legend = make('div', `t3s-legend ${className}`.trim())
  for (const [colour, text, hint] of entries) {
    const key = make('span')
    if (hint) key.title = hint
    const swatch = make('i')
    swatch.style.background = colour
    key.append(swatch, text)
    legend.append(key)
  }
  return legend
}

/** The sparkline's legend: its two lines (named `gpu` and `cpu`) and the budget's, whose text the
 *  panel rewrites. */
export function makeLegend(gpu: string, cpu: string) {
  const budget = document.createTextNode('')
  const legend = makeKeys([
    [GPU_COLOUR, gpu],
    [CPU_COLOUR, cpu],
    [BUDGET_COLOUR, budget],
  ])
  return { legend, budget }
}

/** A time's precision as a hint says it (`StatsDetail`): `n 12 · p50 1.20 ms · p95 1.50 ms ·
 *  ±0.10 ms`, each part it holds. */
export function detailText({ n, p50, p95, boundMs }: StatsDetail) {
  const parts = n === undefined ? [] : [`n ${n}`]
  if (p50 !== undefined) parts.push(`p50 ${format(p50, 'ms')} ms`)
  if (p95 !== undefined) parts.push(`p95 ${format(p95, 'ms')} ms`)
  parts.push(`±${format(boundMs, 'ms')} ms`)
  return parts.join(' · ')
}

/** A time since the world started, ms, as a clock reads it: `mm:ss.mmm`, `h:mm:ss.mmm` past an
 *  hour, the milliseconds whole. */
export function clockOf(time: number) {
  const ms = Math.floor(time),
    pad = (n: number, width = 2) => String(n).padStart(width, '0')
  const hours = Math.floor(ms / 3_600_000),
    minutes = Math.floor(ms / 60_000) % 60,
    seconds = Math.floor(ms / 1000) % 60
  const mmss = `${pad(minutes)}:${pad(seconds)}.${pad(ms % 1000, 3)}`
  return hours ? `${hours}:${mmss}` : mmss
}

/** The clock of the image shown (`#image · mm:ss.mmm`); its number alone without a
 *  time, nothing before a frame. */
export const clockText = (image: number | null, atMs: number | null) =>
  image === null ? '' : atMs === null ? `#${image}` : `#${image} · ${clockOf(atMs)}`

/** Saves `content` as the file `name` through the browser's download: a JSON document's text, or
 *  a file made (a snap's zip). */
export function download(name: string, content: string | Blob) {
  const blob =
    typeof content === 'string' ? new Blob([content], { type: 'application/json' }) : content
  const url = URL.createObjectURL(blob)
  const link = make('a')
  link.href = url
  link.download = name
  link.click()
  // Freed once the click's download has taken the file.
  setTimeout(() => URL.revokeObjectURL(url))
}

/** Whether `row`, a count against what it must reach (`StatsRow.target`), has reached it. */
export const reached = (row: StatsRow) =>
  row.target !== undefined && row.value !== null && row.value >= row.target

/** A row of a tab: its label, value, max of the second, unit and bar. */
export function makeRow(section: string, foldKey: string) {
  const row = make('div', 't3s-row')
  row.dataset.sec = section
  row.dataset.key = foldKey
  row.append(make('span'), make('span'), make('span'), make('span'), make('i', 't3s-bar'))
  return row
}

/** What a row shows of `row`: its text, its max, its bar; `fold` is `open`, `closed` or none. A
 *  value in words (`StatsRow.text`) stands for its number, a count that reached its target is
 *  green; a faint row is greyed. */
export function fillRow(
  element: HTMLElement,
  row: StatsRow,
  label: string,
  hint: string,
  fold: 'open' | 'closed' | null,
  depth: number,
  maxWord: string,
  locale?: string,
) {
  const [name, value, max, unit, bar] = Array.from(element.children) as HTMLElement[]
  setClass(
    element,
    `t3s-row${row.remainder ? ' t3s-rem' : ''}${depth ? ' t3s-child' : ''}${row.faint ? ' t3s-faint' : ''}${row.text === undefined ? '' : ' t3s-txt'}`,
  )
  if (fold) {
    if (element.dataset.fold !== fold) element.dataset.fold = fold
  } else if (element.dataset.fold !== undefined) delete element.dataset.fold
  setTitle(element, hint)
  put(name, label)
  // A profile row shows its median and its 95th percentile.
  put(
    value,
    row.text ??
      (row.p95 === undefined
        ? format(row.value, row.unit, locale)
        : `${format(row.value, row.unit, locale)} / ${format(row.p95, row.unit, locale)}`),
  )
  setClass(value, reached(row) ? 't3s-ok' : '')
  put(max, row.max == null ? '' : `${maxWord} ${format(row.max, row.unit, locale)}`)
  put(unit, row.text === undefined ? UNIT_TEXT[row.unit] : '')
  const scale = `scaleX(${row.share == null ? 0 : row.share.toFixed(3)})`
  if (bar.style.transform !== scale) bar.style.transform = scale
}
