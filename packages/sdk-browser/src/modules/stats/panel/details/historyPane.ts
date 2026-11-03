import { ceilDiv } from '../../../../../../math/src/scalar/integers.ts'
import { quantileOf } from '../../../../../../math/src/scalar/quantile.ts'
import { clamp } from '../../../../../../math/src/scalar/reals.ts'
import { HISTORY_SECONDS, type HistoryPoint } from '../../history.ts'
import { fill, format, make, makeKeys, put, setTitle } from '../dom.ts'
import type { PanelWords } from '../panelWords.ts'
import { nameWord } from '../rows.ts'
import { BUDGET_COLOUR, CAUSED_COLOUR, CPU_COLOUR, GPU_COLOUR } from '../style.ts'
import type { Timed } from '../clock.ts'
import type { PaneContext, PaneView } from './tabs.ts'

/** The image's line, its longest images' bars, a stutter's mark, the scale's lines and figures,
 *  the span the pointer drags. */
const IMAGE_COLOUR = '#e5e7eb',
  LONGEST_COLOUR = 'rgba(229,231,235,.16)',
  STUTTER_COLOUR = '#f87171',
  SCALE_COLOUR = 'rgba(255,255,255,.1)',
  SCALE_TEXT = 'rgba(203,213,225,.75)',
  DRAG_COLOUR = 'rgba(96,165,250,.18)'

/** Two points further apart than this were not read one after the other (the display paused,
 *  the page hidden): the lines break between them. */
const GAP_MS = 2500
/** The shortest span the chart zooms on, and the drag under which a press is no zoom. */
const SHORTEST_SPAN_MS = 5000,
  LEAST_DRAG_PX = 4

/** Each line of the chart: its colour and the point's figure it draws. */
const LINES = [
  [IMAGE_COLOUR, (point: HistoryPoint) => point.frameMs],
  [GPU_COLOUR, (point: HistoryPoint) => point.gpuMs],
  [CPU_COLOUR, (point: HistoryPoint) => point.cpuMs],
] as const

/** The times the chart spans (`performance.now()`, ms): the last `HISTORY_SECONDS` up to now, or
 *  the span the viewer zoomed on. */
interface Span {
  readonly from: number
  readonly to: number
}

/** The whole history up to `now`. */
const liveSpan = (now: number): Span => ({ from: now - HISTORY_SECONDS * 1000, to: now })

/** The chart's frame in pixels: its size, the scale of a device pixel, its top in ms, the x of a
 *  time (`HistoryPoint.at`: a second never read stays a gap), the y of a time. */
interface Frame {
  width: number
  height: number
  ratio: number
  top: number
  x: (at: number) => number
  y: (ms: number) => number
}

/** The share of the figures the chart draws that stand under its top: a spike past it (a load, a
 *  compile) is clipped and marked at the top edge, never the scale. */
const TOP_QUANTILE = 0.95

/** @internal The chart's top in ms over `points`: the `TOP_QUANTILE` of the figures it draws (each
 *  second's image, GPU, CPU and longest image), at least twice the budget, a tenth above both. */
export function chartTop(points: readonly HistoryPoint[], budgetMs: number) {
  const figures = points
    .flatMap((point) => [point.frameMs, point.gpuMs, point.cpuMs, point.frameMaxMs])
    .filter(Number.isFinite)
  return Math.max(budgetMs * 2, quantileOf(figures, TOP_QUANTILE) ?? 0) * 1.1
}

/** The chart's frame for `points` over `span` on a canvas `width` × `height`: its top
 *  (`chartTop`), a time past it drawn at the top edge. */
function frameOf(
  points: readonly HistoryPoint[],
  span: Span,
  [width, height]: readonly [number, number],
  budgetMs: number,
): Frame {
  const top = chartTop(points, budgetMs)
  const ratio = globalThis.devicePixelRatio || 1
  const y = (ms: number) => height - (Math.min(ms, top) / top) * (height - 6 * ratio) - 3 * ratio
  const x = (at: number) => ((at - span.from) / (span.to - span.from)) * width
  return { width, height, ratio, top, x, y }
}

/** @internal The figures of `ticks` the scale writes, in their order of rank, each at `at` (its
 *  text's foot, in pixels): one nearer than `least` to one already written is left unwritten, so
 *  no two overlap. */
export function spacedTicks(ticks: readonly number[], at: (ms: number) => number, least: number) {
  const kept: number[] = []
  for (const ms of ticks)
    if (kept.every((one) => Math.abs(at(one) - at(ms)) >= least)) kept.push(ms)
  return kept
}

/** A text's box on the canvas: its left, right, top and bottom, in device pixels. */
type Box = readonly [number, number, number, number]

/** Whether `box` overlaps one of `boxes`. */
const overlaps = ([left, right, top, bottom]: Box, boxes: readonly Box[]) =>
  boxes.some(([l, r, t, b]) => left < r && l < right && top < b && t < bottom)

/** The scale up the side: a line at twice the budget and at the top, and the figure in ms of the
 *  budget, twice the budget and the top, the budget's first, one too near another's left out
 *  (`spacedTicks`). Returns the boxes of the figures written. */
function drawFigures(pen: CanvasRenderingContext2D, budgetMs: number, frame: Frame): Box[] {
  const { width, ratio, top, y } = frame
  const ticks = [budgetMs, budgetMs * 2, top].filter(
    (ms, i, all) => ms <= top && all.indexOf(ms) === i,
  )
  for (const ms of ticks.slice(1)) {
    const at = Math.round(y(ms)) + 0.5
    pen.beginPath()
    pen.moveTo(0, at)
    pen.lineTo(width, at)
    pen.stroke()
  }
  const line = 12 * ratio
  const foot = (ms: number) => Math.max(y(ms), line)
  pen.textBaseline = 'bottom'
  pen.textAlign = 'left'
  return spacedTicks(ticks, foot, line).map((ms) => {
    const text = `${format(ms, 'ms')} ms`
    pen.fillText(text, 3 * ratio, foot(ms))
    return [3 * ratio, 3 * ratio + pen.measureText(text).width, foot(ms) - line, foot(ms)] as const
  })
}

/** The scale: its figures in ms up the side (`drawFigures`), and a tick and its seconds back from
 *  `now` across the foot, a minute apart over minutes, ten seconds over less; a figure that would
 *  touch another is left unwritten. */
function drawScale(
  pen: CanvasRenderingContext2D,
  span: Span,
  frame: Frame,
  [budgetMs, now]: readonly [number, number],
) {
  const { width, height, ratio, x } = frame
  pen.font = `${10 * ratio}px ui-monospace,Menlo,Consolas,monospace`
  pen.fillStyle = SCALE_TEXT
  pen.strokeStyle = SCALE_COLOUR
  pen.lineWidth = ratio
  const written = drawFigures(pen, budgetMs, frame)
  const every =
    span.to - span.from > 120_000 ? 60_000 : span.to - span.from > 30_000 ? 10_000 : 5000
  const foot = height - 5 * ratio
  pen.textAlign = 'center'
  for (let back = ceilDiv(now - span.to, every) * every; now - back >= span.from; back += every) {
    const at = Math.round(x(now - back)) + 0.5
    if (at < 0 || at > width) continue
    pen.beginPath()
    pen.moveTo(at, height - 4 * ratio)
    pen.lineTo(at, height)
    pen.stroke()
    const text = `−${back / 1000} s`
    const half = pen.measureText(text).width / 2
    const box: Box = [at - half, at + half, foot - 12 * ratio, foot]
    if (back > 0 && box[0] > 0 && box[1] < width && !overlaps(box, written)) {
      pen.fillText(text, at, foot)
      written.push(box)
    }
  }
}

/** The budget's dashed line, each second's longest image a faint bar, the stutters' marks at the
 *  top and the causes' at the foot. */
function drawMarks(
  pen: CanvasRenderingContext2D,
  points: readonly HistoryPoint[],
  { width, height, ratio, x, y }: Frame,
  [budgetMs, bar]: readonly [number, number],
) {
  pen.strokeStyle = BUDGET_COLOUR
  pen.setLineDash([4 * ratio, 4 * ratio])
  pen.beginPath()
  pen.moveTo(0, Math.round(y(budgetMs)) + 0.5)
  pen.lineTo(width, Math.round(y(budgetMs)) + 0.5)
  pen.stroke()
  pen.setLineDash([])
  for (const point of points) {
    const at = x(point.at) - bar / 2
    if (Number.isFinite(point.frameMaxMs)) {
      pen.fillStyle = LONGEST_COLOUR
      pen.fillRect(at, y(point.frameMaxMs), bar, height - y(point.frameMaxMs))
    }
    if (point.stutters > 0) {
      pen.fillStyle = STUTTER_COLOUR
      pen.fillRect(at, 0, bar, 4 * ratio)
    }
    if (point.causes.length) {
      pen.fillStyle = CAUSED_COLOUR
      pen.fillRect(at, height - 4 * ratio, bar, 4 * ratio)
    }
  }
}

/** Each figure a mark at the top edge says was clipped, in its line's colour: each second's longest
 *  image (the image's line under it), the GPU's and the CPU's. */
const CLIPPED = [
  [IMAGE_COLOUR, (point: HistoryPoint) => point.frameMaxMs],
  [GPU_COLOUR, (point: HistoryPoint) => point.gpuMs],
  [CPU_COLOUR, (point: HistoryPoint) => point.cpuMs],
] as const

/** A small triangle under the stutters' band over each second whose figure passes the chart's
 *  top, in its line's colour: the figure is clipped, never the scale; the readout gives it whole. */
function drawClipped(pen: CanvasRenderingContext2D, points: readonly HistoryPoint[], frame: Frame) {
  const { ratio, top, x } = frame
  const edge = 5 * ratio,
    size = 3.5 * ratio
  for (const [colour, figure] of CLIPPED) {
    pen.fillStyle = colour
    for (const point of points) {
      if (!(figure(point) > top)) continue
      const at = x(point.at)
      pen.beginPath()
      pen.moveTo(at, edge)
      pen.lineTo(at - size, edge + 1.6 * size)
      pen.lineTo(at + size, edge + 1.6 * size)
      pen.closePath()
      pen.fill()
    }
  }
}

/** The lines of the image's, the GPU's and the CPU's means a second, broken where one was not
 *  measured and between two points not read one after the other (`GAP_MS`). */
function drawLines(pen: CanvasRenderingContext2D, points: readonly HistoryPoint[], frame: Frame) {
  pen.lineWidth = 1.5 * frame.ratio
  for (const [colour, figure] of LINES) {
    pen.strokeStyle = colour
    pen.beginPath()
    let last = Number.NEGATIVE_INFINITY
    for (const point of points) {
      const ms = figure(point)
      const down = point.at - last <= GAP_MS
      last = Number.isFinite(ms) ? point.at : Number.NEGATIVE_INFINITY
      if (!Number.isFinite(ms)) continue
      if (down) pen.lineTo(frame.x(point.at), frame.y(ms))
      else pen.moveTo(frame.x(point.at), frame.y(ms))
    }
    pen.stroke()
  }
}

/** The points of `points` within `span`. */
const within = (points: readonly HistoryPoint[], { from, to }: Span) =>
  points.filter((point) => point.at >= from && point.at <= to)

/** The chart of `points` over `span` on `canvas`, sized to its box: the scale, the marks, the
 *  lines, and the span the pointer drags (`dragged`, in CSS pixels). */
function drawChart(
  canvas: HTMLCanvasElement,
  points: readonly HistoryPoint[],
  [span, now, budgetMs]: readonly [Span, number, number],
  dragged: readonly [number, number] | null,
) {
  const ratio = globalThis.devicePixelRatio || 1
  const width = Math.round(canvas.clientWidth * ratio),
    height = Math.round(canvas.clientHeight * ratio)
  if (!width || !height) return
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  const pen = canvas.getContext('2d')
  if (!pen) return
  pen.clearRect(0, 0, width, height)
  const shown = within(points, span)
  const frame = frameOf(shown, span, [width, height], budgetMs)
  drawScale(pen, span, frame, [budgetMs, now])
  const bar = Math.max(1, (width * 1000) / (span.to - span.from))
  drawMarks(pen, shown, frame, [budgetMs, bar])
  drawLines(pen, shown, frame)
  drawClipped(pen, shown, frame)
  if (dragged) {
    pen.fillStyle = DRAG_COLOUR
    const [a, b] = dragged
    pen.fillRect(Math.min(a, b) * ratio, 0, Math.abs(b - a) * ratio, height)
  }
}

/** The time at `offsetX` across the chart shown `width` wide over `span`. */
const timeAt = (span: Span, offsetX: number, width: number) =>
  span.from + (offsetX / width) * (span.to - span.from)

/** @internal The second at `offsetX` across the chart shown `width` wide over `span`: the point
 *  read nearest that time, within a second of it; `null` where none was read. */
export function pointAt(
  points: readonly HistoryPoint[],
  offsetX: number,
  width: number,
  span: Span,
) {
  if (!(width > 0) || !points.length) return null
  const at = timeAt(span, offsetX, width)
  let nearest: HistoryPoint | null = null
  for (const point of points)
    if (!nearest || Math.abs(point.at - at) < Math.abs(nearest.at - at)) nearest = point
  return nearest && Math.abs(nearest.at - at) <= 1000 ? nearest : null
}

/** @internal The span a drag from `a` to `b` (CSS pixels) across the chart shown `width` wide
 *  over `span` zooms on; `null` for a press that barely moved. */
export function spanOf(span: Span, [a, b]: readonly [number, number], width: number): Span | null {
  if (!(width > 0) || Math.abs(b - a) < LEAST_DRAG_PX) return null
  const [left, right] = a < b ? [a, b] : [b, a]
  const from = timeAt(span, clamp(left, 0, width), width),
    to = timeAt(span, clamp(right, 0, width), width)
  const middle = (from + to) / 2
  const half = Math.max(to - from, SHORTEST_SPAN_MS) / 2
  return { from: middle - half, to: middle + half }
}

/** What the readout says of `point`: how long ago, its times and the causes its images named. */
function readout(words: PanelWords, point: HistoryPoint, now: number) {
  const said = fill(words.labelOf('history.point'), {
    ago: Math.max(0, Math.round((now - point.at) / 1000)),
    frame: format(point.frameMs, 'ms'),
    max: format(point.frameMaxMs, 'ms'),
    gpu: format(point.gpuMs, 'ms'),
    cpu: format(point.cpuMs, 'ms'),
  })
  const causes = point.causes.map((name) => nameWord(words, 'cause', name)).join(', ')
  return causes ? `${said} · ${causes}` : said
}

/** What the readout says of the span zoomed on: how far back it runs from now. */
const zoomedText = (words: PanelWords, { from, to }: Span, now: number) =>
  fill(words.labelOf('history.zoom'), {
    from: Math.max(0, Math.round((now - from) / 1000)),
    to: Math.max(0, Math.round((now - to) / 1000)),
  })

/** The History tab's elements in `pane`, a column the chart fills: the legend, the chart, the
 *  readout under it. */
function buildHistory(pane: HTMLElement, { word, labelOf }: PanelWords) {
  const legend = makeKeys([
    [IMAGE_COLOUR, labelOf('summary.frame')],
    [GPU_COLOUR, labelOf('summary.gpuShort')],
    [CPU_COLOUR, labelOf('summary.cpuShort')],
    [BUDGET_COLOUR, labelOf('summary.budget')],
    [STUTTER_COLOUR, labelOf('history.stutter')],
    [CAUSED_COLOUR, labelOf('history.cause')],
    [IMAGE_COLOUR, labelOf('history.clipped')],
  ])
  pane.className = `${pane.className} t3x-fill`
  const chart = make('canvas', 't3x-chart')
  chart.title = `${word('tab.history', 'hint')} ${word('history.zoom', 'hint')}`
  const read = make('div', 't3x-read')
  pane.append(legend, chart, read)
  return { chart, read }
}

/** What the chart shows: the second pointed at, the span zoomed on, where a press began and the
 *  span it drags (CSS pixels), the refresh budget. */
interface ChartView {
  pointed: HistoryPoint | null
  zoomed: Span | null
  pressed: number | null
  dragged: readonly [number, number] | null
  budget: number
}

/** What the chart's pointer works with: what counts a handler's time as the panel's own, the
 *  points kept, the span shown, and what draws the chart and says the readout again. */
interface ChartActs {
  readonly timed: Timed
  readonly points: () => readonly HistoryPoint[]
  readonly span: () => Span
  readonly draw: () => void
  readonly say: () => void
}

/** The chart's pointer over `view`: a press, a drag drawn as it goes and the second under the
 *  pointer read, a release that zooms on the span dragged, a double click back to the whole, a
 *  leave that drops the drag (drawn again without it); each handler the panel's own time. */
function bindChart(chart: HTMLCanvasElement, view: ChartView, act: ChartActs) {
  const { points, span, draw, say } = act
  const on = (type: string, handle: (event: PointerEvent) => void) =>
    chart.addEventListener(
      type,
      act.timed((event: Event) => handle(event as PointerEvent)),
    )
  on('pointerdown', ({ offsetX }) => {
    view.pressed = offsetX
  })
  on('pointermove', ({ offsetX }) => {
    if (view.pressed !== null) {
      view.dragged = [view.pressed, offsetX]
      draw()
    }
    view.pointed = pointAt(points(), offsetX, chart.clientWidth, span())
    say()
  })
  on('pointerup', ({ offsetX }) => {
    if (view.pressed !== null)
      view.zoomed = spanOf(span(), [view.pressed, offsetX], chart.clientWidth) ?? view.zoomed
    view.pressed = view.dragged = null
    draw()
    say()
  })
  on('dblclick', () => {
    view.zoomed = null
    draw()
    say()
  })
  on('pointerleave', () => {
    const dragging = view.dragged !== null
    view.pointed = view.pressed = view.dragged = null
    if (dragging) draw()
    say()
  })
}

/**
 * The History tab: the last minutes the collector kept (`FrameHistory`, a point a second, read
 * whatever level the panel shows), drawn as a chart over time — a second never read stays a gap —:
 * the image's, the GPU's and the CPU's mean each second, each second's longest image a faint bar,
 * the budget a dashed line, a red mark over a second that stuttered and a yellow one under a
 * second whose images named a cause, a scale in ms up the side and in seconds back across the
 * foot. The chart fills the pane's height; its top stands on most of the seconds shown
 * (`chartTop`), a spike past it clipped and marked at the top edge. The pointer reads a second in
 * words under it; a drag zooms on a span, held still while shown, and a double click goes back to
 * the whole; a pointer that leaves drops its drag. Nothing kept yet, it says so. The pointer's
 * reads and draws are the panel's own time (`timed`).
 */
export function historyPane(pane: HTMLElement, context: PaneContext): PaneView {
  const { words, collector } = context
  const { labelOf } = words
  const { chart, read } = buildHistory(pane, words)
  const view: ChartView = { pointed: null, zoomed: null, pressed: null, dragged: null, budget: 0 }
  const points = () => collector.history().points()
  const span = () => view.zoomed ?? liveSpan(performance.now())
  const say = () => {
    const kept = points()
    const now = performance.now()
    if (!kept.length) put(read, labelOf('history.unread'))
    else if (view.pointed) put(read, readout(words, view.pointed, now))
    else put(read, view.zoomed ? zoomedText(words, view.zoomed, now) : '')
    setTitle(read, kept.length ? '' : words.word('history.unread', 'hint'))
  }
  const draw = () =>
    drawChart(chart, points(), [span(), performance.now(), view.budget], view.dragged)
  bindChart(chart, view, { timed: context.timed, points, span, draw, say })
  return {
    render(_report, budgetMs) {
      view.budget = budgetMs
      draw()
      say()
    },
  }
}
