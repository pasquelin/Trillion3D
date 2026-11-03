import type { StatsTab } from '../../../../../../sdk-core/src/modules/stats/descriptor.ts'
import {
  seriesKey,
  type StatsRow,
  type StatsSection,
} from '../../../../../../sdk-core/src/modules/stats/report.ts'
import { format, make, put, setClass, setTitle, UNIT_TEXT } from '../dom.ts'
import type { PanelWords } from '../panelWords.ts'
import { folds, rowWords } from '../rows.ts'
import { CPU_COLOUR, GPU_COLOUR } from '../style.ts'
import { keyedChildren } from './keyed.ts'
import { localeNow, sectionHead } from './sectionHead.ts'
import type { PaneContext, PaneView } from './tabs.ts'
import type { FrameHistory } from '../../history.ts'
import type { PanelState } from '../build.ts'

/** @internal The table's columns, each sortable: the name (the pipeline's order), then a row's
 *  figures; the trend beside them is drawn, not sorted. */
export const COLUMNS = ['name', 'avg', 'p95', 'max', 'share'] as const
type Column = (typeof COLUMNS)[number]

/** The seconds each row's trend draws: the last minute, one mean a second (`FrameHistory`). */
const TREND_SECONDS = 60

/** Each figure column's value of a row: its mean, 95th percentile (a profile row's own, else its
 *  time's), highest and share of the section; `null` unmeasured. */
const FIGURES: Readonly<Record<Exclude<Column, 'name'>, (row: StatsRow) => number | null>> = {
  avg: (row) => row.value,
  p95: (row) => row.p95 ?? row.detail?.p95 ?? null,
  max: (row) => row.max,
  share: (row) => row.share,
}

/** How the viewer sorted the table: by `column`, the largest first when `descending` (never by
 *  name: its one order is the pipeline's). */
interface Sort {
  column: Column
  descending: boolean
}

/** @internal `rows` (siblings: a section's stages, or one stage's passes) as `sort` orders them: by name the
 *  report's own order (the pipeline's); by a figure the rows of the section's sum ranked, the
 *  remainder, the views beside and the `?profile` measures after them in the report's order. */
export function sortedRows(rows: readonly StatsRow[], { column, descending }: Sort) {
  if (column === 'name') return rows
  const figure = FIGURES[column]
  const sign = descending ? -1 : 1
  const ranked = rows.filter((row) => row.share !== null && !row.remainder && !row.profile)
  ranked.sort((a, b) => sign * ((figure(a) ?? -1) - (figure(b) ?? -1)))
  return [...ranked, ...rows.filter((row) => !ranked.includes(row))]
}

/** A row of the table as laid out: its row, its element key (`<section>/<row>[/<pass>]`), its
 *  depth and its history's series key (`FrameHistory.series`). */
interface Line {
  readonly row: StatsRow
  readonly key: string
  readonly depth: number
  readonly series: string
}

/** The lines of `section` as sorted, each row of several children followed by them while it is
 *  unfolded (`unfolded`). */
function linesOf(section: StatsSection, sort: Sort, unfolded: Readonly<Record<string, boolean>>) {
  const lines: Line[] = []
  const add = (rows: readonly StatsRow[], depth: number, parent: Line | null) => {
    for (const row of sortedRows(rows, sort)) {
      const line: Line = {
        row,
        key: parent ? `${parent.key}/${row.key}` : `${section.id}/${row.key}`,
        depth,
        series: seriesKey(row.key, parent?.series),
      }
      lines.push(line)
      if (folds(row) && unfolded[line.key]) add(row.children!, depth + 1, line)
    }
  }
  add(section.rows, 0, null)
  return lines
}

/** A time's colour against the refresh budget: orange past a quarter of it, red past a half. */
function budgetTone(row: StatsRow, budgetMs: number) {
  if (row.unit !== 'ms' || row.value === null || row.profile) return ''
  return row.value > budgetMs / 2 ? 't3s-bad' : row.value > budgetMs / 4 ? 't3s-warn' : ''
}

/** A trend's canvas in device pixels, and the display's scale and the frame's width it was
 *  measured at (the panel's type follows the frame's width). */
interface TrendBox {
  readonly width: number
  readonly height: number
  readonly ratio: number
  readonly frame: number
}

/** Draws `values` (oldest first, `NaN` a gap) as a line on `canvas`, `box` in device pixels, from 0
 *  to their highest; the newest at the right edge, a second a step. */
function drawTrend(
  canvas: HTMLCanvasElement,
  values: readonly number[],
  colour: string,
  { width, height, ratio }: TrendBox,
) {
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  const pen = canvas.getContext('2d')
  if (!pen) return
  pen.clearRect(0, 0, width, height)
  const top = Math.max(...values.filter(Number.isFinite), 1e-6)
  const step = width / TREND_SECONDS
  pen.strokeStyle = colour
  pen.lineWidth = ratio
  pen.beginPath()
  let down = false
  values.forEach((value, i) => {
    if (!Number.isFinite(value)) return void (down = false)
    const x = width - (values.length - i - 0.5) * step,
      y = height - ratio - (value / top) * (height - 2 * ratio)
    if (down) pen.lineTo(x, y)
    else pen.moveTo(x, y)
    down = true
  })
  pen.stroke()
}

/** The trend's canvas of a row's element (`makeLine`). */
const trendOf = (element: HTMLElement) =>
  element.lastElementChild!.firstElementChild as HTMLCanvasElement

/** A row's element: its name, its four figures and its trend. */
function makeLine() {
  const element = make('div', 't3x-row')
  const trend = make('canvas', 't3x-trend')
  const cell = make('span')
  cell.append(trend)
  element.append(make('span', 't3x-name'), ...COLUMNS.slice(1).map(() => make('span')), cell)
  return element
}

/** A figure of `row` in its cell: the number alone when its unit is the header's (`unit`, the
 *  section's), else its own unit beside it (a count among the shadows' times). */
function figureText(
  value: number | null,
  row: StatsRow,
  unit: StatsSection['unit'],
  locale?: string,
) {
  const text = format(value, row.unit, locale)
  const own = UNIT_TEXT[row.unit]
  return row.unit === unit || !own || value == null ? text : `${text} ${own}`
}

/** What a line's element shows: its words, its figures, its fold (`unfolded`), its zebra stripe,
 *  its tone. */
function fillLine(
  element: HTMLElement,
  line: Line,
  {
    words,
    unit,
    budgetMs,
    zebra,
    picked,
    unfolded,
  }: {
    words: PanelWords
    unit: StatsSection['unit']
    budgetMs: number
    zebra: boolean
    picked: boolean
    unfolded: Readonly<Record<string, boolean>>
  },
) {
  const { row, depth } = line
  if (folds(row)) element.dataset.open = String(!!unfolded[line.key])
  else delete element.dataset.open
  const [name, avg, p95, max, share] = Array.from(element.children) as HTMLElement[]
  const { label, hint } = rowWords(row, depth, words)
  const open = folds(row)
    ? element.dataset.open === 'true'
      ? ' t3x-fold t3x-open'
      : ' t3x-fold'
    : ''
  const dim = row.faint || !row.value ? ' t3x-dim' : ''
  setClass(
    element,
    `t3x-row${open}${dim}${row.remainder ? ' t3x-rem' : ''}${zebra ? ' t3x-z' : ''}${picked ? ' t3x-picked' : ''}`,
  )
  name.style.setProperty('--depth', String(depth))
  name.style.setProperty('--guide', depth ? 'block' : 'none')
  put(name, label)
  setTitle(name, hint)
  const locale = localeNow()
  put(avg, row.text ?? figureText(row.value, row, unit, locale))
  setClass(avg, budgetTone(row, budgetMs))
  put(p95, figureText(FIGURES.p95(row), row, unit, locale))
  put(max, figureText(row.max, row, unit, locale))
  put(share, row.share === null ? '—' : (row.share * 100).toFixed(1))
}

/** The header: one button a column, its unit in its name, its hint its title, the sorted one
 *  saying so (`aria-sort`); a click sorts by it (`sortBy`). */
function makeHeader(words: PanelWords, sortBy: (column: Column) => void) {
  const header = make('div', 't3x-th')
  const buttons = COLUMNS.map((column) => {
    const button = make('button')
    button.type = 'button'
    button.title = words.word(`table.${column}`, 'hint')
    button.addEventListener('click', () => sortBy(column))
    header.append(button)
    return button
  })
  const trend = make('span', '', words.labelOf('table.trend'))
  trend.title = words.word('table.trend', 'hint')
  header.append(trend)
  return { header, buttons }
}

/** The header as the section and `sort` stand: each column's name, the times' unit beside. */
function renderHeader(
  words: PanelWords,
  buttons: readonly HTMLButtonElement[],
  section: StatsSection,
  sort: Sort,
) {
  const unit = UNIT_TEXT[section.unit]
  COLUMNS.forEach((column, i) => {
    const label = words.labelOf(`table.${column}`)
    put(buttons[i], column === 'name' || column === 'share' || !unit ? label : `${label} (${unit})`)
    // By name the rows stand in the pipeline's order: sorted, in no order of the names themselves.
    const order = column === 'name' ? 'other' : sort.descending ? 'descending' : 'ascending'
    if (column === sort.column) buttons[i].setAttribute('aria-sort', order)
    else buttons[i].removeAttribute('aria-sort')
  })
}

/** The tab's elements in `pane`: its section's line, then the table — its header (`sortBy` a
 *  column's click), then the rows' box, which takes no box of its own: each row's cells are the
 *  grid's. */
function buildTable(pane: HTMLElement, words: PanelWords, sortBy: (column: Column) => void) {
  const head = sectionHead()
  const { header, buttons } = makeHeader(words, sortBy)
  const table = make('div', 't3x-table')
  const body = make('div')
  body.style.display = 'contents'
  table.append(header, body)
  pane.append(head.line, table)
  return { head, buttons, body }
}

/** The rows' trends of one table: each drawn again only when the history has a new point
 *  (`FrameHistory.version`) or the trends' size changed — never at each report. Every trend's
 *  canvas has one size, set by the style in the panel's type: measured once, on the first laid out,
 *  and again only when the display's scale or the frame's width (`state.frameWidth`, which the
 *  type follows) changes; none drawn while it measures nothing (the pane hidden). */
function trendPainter(history: () => FrameHistory, colour: string, state: PanelState) {
  let box: TrendBox | null = null
  let drawn = new WeakMap<HTMLCanvasElement, number>()
  const measure = (canvas: HTMLCanvasElement | undefined) => {
    const ratio = globalThis.devicePixelRatio || 1,
      frame = state.frameWidth
    if ((box && box.ratio === ratio && box.frame === frame) || !canvas) return box
    const width = Math.round(canvas.clientWidth * ratio),
      height = Math.round(canvas.clientHeight * ratio)
    box = width && height ? { width, height, ratio, frame } : null
    drawn = new WeakMap()
    return box
  }
  /** Draws the trend of each row's element of `elements` (`makeLine`), the line laid out at its
   *  place in `lines`, where its history moved. */
  return (elements: readonly HTMLElement[], lines: readonly Line[]) => {
    const size = measure(elements[0] && trendOf(elements[0]))
    if (!size) return
    const now = history(),
      version = now.version()
    elements.forEach((element, i) => {
      const canvas = trendOf(element)
      if (drawn.get(canvas) === version) return
      drawTrend(canvas, now.series(lines[i].series, TREND_SECONDS), colour, size)
      drawn.set(canvas, version)
    })
  }
}

/**
 * A section of the report (`id`: the GPU, the CPU, the shadows, the memory, the scene — whatever
 * section the engine adds) as a table: each row its name, its mean, 95th percentile, highest and
 * share, the section's unit in the header (a row of another unit says its own), a stage's passes
 * under it once unfolded (a click on its name; a guide joins them to it), a mean coloured against
 * the refresh budget, a row of nothing greyed, and its last minute drawn beside
 * (`FrameHistory.series`, `trendPainter`: once a new second). A click on a figure's column sorts by it, again the other way; on the
 * name, back to the pipeline's order. Rows are elements made once by key and rewritten in place,
 * zebra striped as laid out.
 */
export function tablePane(pane: HTMLElement, id: StatsTab, context: PaneContext): PaneView {
  const { words, layout, keep, collector, redraw, state } = context
  const sort: Sort = { column: 'name', descending: false }
  const { head, buttons, body } = buildTable(pane, words, (column) => {
    sort.descending = column !== 'name' && (column !== sort.column || !sort.descending)
    sort.column = column
    redraw()
  })
  const elements = new Map<string, HTMLElement>()
  const paint = trendPainter(collector.history, id === 'cpu' ? CPU_COLOUR : GPU_COLOUR, state)
  // The row a click on the Overview marked, brought into view once.
  let picked: string | null = null,
    scroll = false
  const makeRow = (key: string) => {
    const element = makeLine()
    element.children[0].addEventListener('click', () => {
      if (element.dataset.open === undefined) return
      layout.unfolded[key] = !layout.unfolded[key]
      keep()
      redraw()
    })
    return element
  }
  return {
    render(report, budgetMs) {
      const section = report.sections.find((one) => one.id === id)
      if (!section) return
      head.render(words, section, localeNow())
      renderHeader(words, buttons, section, sort)
      const lines = linesOf(section, sort, layout.unfolded)
      const shown = keyedChildren(
        body,
        elements,
        lines.map((line) => line.key),
        makeRow,
      )
      lines.forEach((line, i) => {
        const element = shown[i]
        const isPicked = line.key === picked
        fillLine(element, line, {
          ...{ words, unit: section.unit, budgetMs, zebra: i % 2 === 1 },
          ...{ picked: isPicked, unfolded: layout.unfolded },
        })
        if (isPicked && scroll) element.firstElementChild?.scrollIntoView?.({ block: 'nearest' })
      })
      scroll = false
      paint(shown, lines)
    },
    mark(key) {
      picked = `${id}/${key}`
      scroll = true
    },
  }
}
