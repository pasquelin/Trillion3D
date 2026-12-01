import {
  CADENCE_BUCKETS,
  type StatsReport,
} from '../../../../../sdk-core/src/modules/stats/report.ts'
import { FALLBACK_REFRESH_MS } from '../../../frame/scale/scaleTargets.ts'
import type { ImageFigures } from '../../../../../sdk-core/src/modules/stats/shownImage.ts'
import type { StatsCollector } from '../collect.ts'
import { SUMMARY_LINES, type PanelParts, type PanelState, type SummaryLine } from './build.ts'
import { everyText, renderControls } from './controls.ts'
import type { Details } from './details/details.ts'
import { clockText, detailText, fill, format, put, setClass, setTitle, tone } from './dom.ts'
import type { Layout } from './layout.ts'
import type { PanelWords } from './panelWords.ts'
import type { sparkline } from './spark.ts'
import type { ImageStrip } from './strip.ts'
import { renderTools } from './tools.ts'

type Summary = StatsReport['summary']

/** The dot's class by its tone (`tone`), made once: the header is written as each image is shown. */
const DOT_CLASS: Readonly<Record<string, string>> = {
  '': 't3s-dot',
  't3s-ok': 't3s-dot t3s-ok',
  't3s-warn': 't3s-dot t3s-warn',
  't3s-bad': 't3s-dot t3s-bad',
}

/** What the viewer asked beyond the panel's own reading, as the header's tag says it: the still
 *  pose measured, the GPU's sampling chosen, the display paused. */
function askedTag(words: PanelWords, ask: StatsCollector['ask']) {
  const { labelOf } = words
  const tags = []
  if (ask.drawStill) tags.push(labelOf('summary.stillMeasured'))
  if (ask.every !== null) tags.push(`${labelOf('control.every')} ${everyText(words, ask.every)}`)
  if (ask.paused) tags.push(labelOf('summary.paused'))
  return tags.join(' · ')
}

/** The header's figures, written as each image is shown: the rate and time of the last image
 *  shown — none while the view holds or every image is withheld, which its tag says —, its CPU
 *  time and the GPU timer's last, the tag of a GPU time an earlier image's. */
function renderHeadImage(
  parts: PanelParts,
  { labelOf }: PanelWords,
  f: ImageFigures,
  budgetMs: number,
) {
  const colour = tone(f.shownMs, budgetMs)
  setClass(parts.dot, DOT_CLASS[colour])
  put(parts.fps, f.fps === null ? '—' : String(Math.round(f.fps)))
  put(parts.frame, format(f.shownMs, 'ms'))
  setClass(parts.frame, colour)
  put(parts.held, f.held ? labelOf('summary.held') : f.withheld ? labelOf('verdict.withheld') : '')
  put(parts.last, f.gpuLast ? labelOf('summary.last') : '')
  put(parts.cpuHead, format(f.cpuMs, 'ms'))
  put(parts.gpuHead, format(f.gpuMs, 'ms'))
  setClass(parts.gpuHead, tone(f.gpuMs, budgetMs))
}

/** The header's tags beside the figures, the panel's ticks alone: what the viewer asked, the
 *  world read, the tags' hint, and the clock of the image shown. */
function renderHeader(
  parts: PanelParts,
  words: PanelWords,
  [s, f]: readonly [Summary, ImageFigures],
  ask: StatsCollector['ask'],
) {
  const { labelOf } = words
  put(parts.asked, askedTag(words, ask))
  // On a page of several worlds: the first made is the main view, the others are worlds.
  put(
    parts.worldTag,
    s.worldCount > 1
      ? `${labelOf(s.worldIndex === 0 ? 'summary.mainView' : 'summary.world')} · ${s.worldIndex + 1}/${s.worldCount}`
      : '',
  )
  // Images drawn and none shown: the tag says they are withheld, its hint why.
  const withheld = f.withheld && !f.held
  setTitle(
    parts.tags,
    [parts.held, parts.last, parts.asked, parts.worldTag]
      .map((tag) =>
        withheld && tag === parts.held ? words.word('verdict.withheld', 'hint') : tag.textContent,
      )
      .filter(Boolean)
      .join(' · '),
  )
  put(parts.clock, clockText(s.image, s.imageAtMs))
}

/** Writes a summary line's value: `text`, or a dim dash where it has none. */
function putValue(value: HTMLElement, text: string | null) {
  put(value, text ?? '—')
  setClass(value, text === null ? 't3s-none' : '')
}

/** The screen line's hint, the panel's ticks alone: its words, then the window's distribution of
 *  the images over the refreshes, each share named as such. */
function screenHint({ word, labelOf }: PanelWords, s: Summary) {
  const shares = s.cadence
    .filter((bucket) => bucket.share >= 0.005)
    .map((bucket) =>
      fill(
        labelOf(
          bucket.refreshes >= CADENCE_BUCKETS ? 'summary.screenShareOrMore' : 'summary.screenShare',
        ),
        { share: Math.round(bucket.share * 100), n: bucket.refreshes },
      ),
    )
  return [word('summary.screen', 'hint'), shares.join(' · ')].filter(Boolean).join(' ')
}

/** The bound's words by bound (`FrameBound`), keys made once. */
const BOUND_KEY = { gpu: 'bound.gpu', cpu: 'bound.cpu', pacing: 'bound.pacing' } as const

/** A time in the panel's words: its milliseconds, or none where it was not measured. */
const msText = (ms: number | null) => (ms === null ? null : `${format(ms, 'ms')} ms`)

/** A line's value from the image's figures (`ImageFigures`): its time; the saving that lands the
 *  image one refresh sooner with the rate it buys; what bound it; the refreshes it came after; the
 *  still line's words while the view holds; none where it was not measured. */
function valueText(id: SummaryLine, f: ImageFigures, { labelOf }: PanelWords) {
  switch (id) {
    case 'still':
      return f.held ? labelOf('summary.stillValue') : null
    case 'frame':
      return msText(f.frameMs)
    case 'gpu':
      return msText(f.gpuMs)
    case 'cpu':
      return msText(f.cpuMs)
    case 'wait':
      return msText(f.waitMs)
    case 'gpuIdle':
      return msText(f.gpuIdleMs)
    case 'bound':
      return f.bound && labelOf(BOUND_KEY[f.bound])
    case 'screen':
      return f.refreshes === null
        ? null
        : labelOf('summary.screenValue').replace('{n}', String(f.refreshes))
    case 'toNext': {
      if (f.toNextRefreshMs === null) return null
      const rate = f.rateAtNextRefresh === null ? '—' : String(Math.round(f.rateAtNextRefresh))
      return `${format(f.toNextRefreshMs, 'ms')} ms → ${rate} ${labelOf('unit.fps')}`
    }
  }
}

/** The summary's values, written as each image is shown: every line the image's own figure, the
 *  GPU's and its idle's label marked when they are an earlier image's (`gpuLabels`). */
function renderLineValues(
  parts: PanelParts,
  words: PanelWords,
  f: ImageFigures,
  gpuLabels: GpuLabels,
) {
  for (const id of SUMMARY_LINES) putValue(parts.lines[id].value, valueText(id, f, words))
  put(parts.lines.gpu.label, gpuLabels.gpu[f.gpuLast ? 1 : 0])
  put(parts.lines.gpuIdle.label, gpuLabels.gpuIdle[f.gpuLast ? 1 : 0])
}

/** The GPU's and its idle's labels, plain and marked as an earlier image's: made once. */
type GpuLabels = Readonly<Record<'gpu' | 'gpuIdle', readonly [string, string]>>
const gpuLabelsOf = ({ labelOf }: PanelWords): GpuLabels => {
  const marked = (key: string) =>
    [labelOf(key), `${labelOf(key)} · ${labelOf('summary.last')}`] as const
  return { gpu: marked('summary.gpu'), gpuIdle: marked('summary.gpuIdle') }
}

/** A clock's step in microseconds, to a tenth. */
const microseconds = (ms: number) => (1000 * ms).toFixed(1)

/** The frame line's precision: its median on the display's grid, its 95th percentile, how many
 *  intervals, the frames held and the stutters. */
function frameDetails({ labelOf }: PanelWords, s: Summary) {
  const { frame, heldFrames, stutters } = s.details
  if (!frame) return []
  const median =
    s.refreshesPerImage !== null && s.refreshMs !== null
      ? fill(labelOf('detail.median'), {
          p50: format(frame.p50, 'ms'),
          n: s.refreshesPerImage,
          refresh: format(s.refreshMs, 'ms'),
        })
      : `p50 ${format(frame.p50, 'ms')} ms`
  const parts = [median, `p95 ${format(frame.p95, 'ms')} ms`, `n ${frame.n}`]
  if (heldFrames !== null) parts.push(fill(labelOf('detail.held'), { n: heldFrames }))
  if (stutters !== null) parts.push(fill(labelOf('detail.stutters'), { n: stutters }))
  return parts
}

/** The GPU line's precision: its bound and count, the samples taken and given up, the timer's step. */
function gpuDetails({ labelOf }: PanelWords, s: Summary) {
  const { gpu, sampledFrames, droppedSamples, quantumNs } = s.details
  const parts = gpu ? [detailText({ n: gpu.n, boundMs: gpu.boundMs })] : []
  if (sampledFrames !== null)
    parts.push(fill(labelOf('detail.samples'), { n: sampledFrames, d: droppedSamples ?? '—' }))
  if (quantumNs !== null)
    parts.push(fill(labelOf('detail.gpuClock'), { us: microseconds(quantumNs / 1e6) }))
  return parts
}

/** What a summary line's hint adds to its words: the window's precision of each figure, the
 *  clocks' steps (`StatsSummaryDetails`), what the image's own bound means (`ImageFigures`). */
function detailsOf(words: PanelWords, id: SummaryLine, s: Summary, f: ImageFigures): string[] {
  const { cpu, idle, cpuClockMs } = s.details
  const { bound } = f
  if (id === 'frame') return frameDetails(words, s)
  if (id === 'gpu') return gpuDetails(words, s)
  if (id === 'cpu') {
    const parts = cpu ? [detailText({ n: cpu.n, boundMs: cpu.boundMs })] : []
    if (cpuClockMs !== null)
      parts.push(fill(words.labelOf('detail.cpuClock'), { us: microseconds(cpuClockMs) }))
    return parts
  }
  if (id === 'gpuIdle' && idle) return [detailText({ n: idle.n, boundMs: idle.boundMs })]
  if (id === 'bound' && bound) return [words.word(BOUND_KEY[bound], 'hint')]
  return []
}

/** A line's hint: its words, then what `detailsOf` adds. */
function hintOf(words: PanelWords, id: SummaryLine, s: Summary, f: ImageFigures) {
  return [words.word(`summary.${id}`, 'hint'), ...detailsOf(words, id, s, f)]
    .filter(Boolean)
    .join(' · ')
}

/** The summary block's labels and hints, the panel's ticks alone, every line always laid out so
 *  the block keeps its height: each line's words, then the window's precision beside (its count,
 *  median, 95th percentile, named as such), the screen's label the display's rate. The values are
 *  the image's (`renderLineValues`). */
function renderSummary(
  parts: PanelParts,
  words: PanelWords,
  [s, f]: readonly [Summary, ImageFigures],
  budgetMs: number,
) {
  const { word, labelOf } = words
  for (const id of SUMMARY_LINES) {
    const { label, line } = parts.lines[id]
    const key = `summary.${id}`
    if (id === 'screen') {
      put(label, fill(labelOf(key), { hz: Math.round(1000 / budgetMs) }))
      setTitle(line, screenHint(words, s))
      continue
    }
    if (id !== 'gpu' && id !== 'gpuIdle') put(label, labelOf(key))
    setTitle(
      line,
      id !== 'still'
        ? hintOf(words, id, s, f)
        : f.held
          ? `${word(key, 'hint')} ${word('summary.stillValue', 'hint')}`
          : word(key, 'hint'),
    )
  }
}

/** What `createRenderer` draws with. */
interface RenderContext {
  parts: PanelParts
  words: PanelWords
  layout: Layout
  spark: ReturnType<typeof sparkline>
  strip: ImageStrip
  /** What the viewer asked, the readers' state, and a tick's fault. */
  collector: StatsCollector
  state: PanelState
  /** The details window, drawn while it is open. */
  details: Details
}

/**
 * The panel's drawing: `report` draws one report at the panel's ticks — the header always;
 * folded, nothing more of the panel. Open: the panel's own controls, the sparkline and its budget,
 * the image strip, the summary, the instruments' controls. The details window, while open, draws
 * the report as well, whatever the panel's fold. `image` writes the figures of the image just
 * shown (`StatsCollector.image`) between them, as each lands: the header's, and open the summary's
 * values; a tick writes them as well, with the same figures.
 *
 * Cost of `image`, once per image shown while the panel is visible and not paused: the figures
 * read (O(1), nothing made: `../../../../../sdk-core/src/modules/stats/shownImage.ts`), five
 * header elements and, open, nine values and two labels compared and written only when they
 * changed (`put`); it makes the texts of the numbers it writes, nothing else. The tick, four times
 * a second, writes the rest: tags, hints, labels, sparkline, strip, details.
 */
export function createRenderer(context: RenderContext) {
  const { parts, words, layout, spark, strip, collector, state, details } = context
  const gpuLabels = gpuLabelsOf(words)
  // The refresh the last tick read: the budget of an image whose own is not known.
  let budgetMs = FALLBACK_REFRESH_MS
  const image = (f = collector.image()) => {
    renderHeadImage(parts, words, f, f.refreshMs ?? budgetMs)
    if (!layout.compact) renderLineValues(parts, words, f, gpuLabels)
  }
  return {
    image: () => image(),
    report(report: StatsReport) {
      const { summary: s } = report
      budgetMs = s.refreshMs ?? FALLBACK_REFRESH_MS
      const f = collector.image()
      image(f)
      renderHeader(parts, words, [s, f], collector.ask)
      parts.panel.removeAttribute('data-empty')
      details.render(report, budgetMs)
      if (layout.compact) return
      renderTools(parts.tools, words, collector.watched())
      spark.draw(budgetMs)
      strip.draw()
      put(parts.budget, ` ${words.labelOf('summary.budget')} ${format(budgetMs, 'ms')}`)
      renderSummary(parts, words, [s, f], budgetMs)
      renderControls(parts.controls, words, collector, state)
    },
  }
}
