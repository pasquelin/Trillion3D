import {
  CADENCE_BUCKETS,
  type StatsReport,
} from '../../../../../sdk-core/src/modules/stats/report.ts'
import { FALLBACK_REFRESH_MS } from '../../../frame/scale/scaleTargets.ts'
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
/** The pace at the window's last frame (`TimeWindow.cadence.pace`). */
type PaceWindow = NonNullable<NonNullable<Summary['details']['cadence']>['pace']>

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

/** The header line: frames a second, the frame's time, the tags and the CPU and GPU times. */
function renderHeader(
  parts: PanelParts,
  words: PanelWords,
  s: Summary,
  budgetMs: number,
  ask: StatsCollector['ask'],
) {
  const { labelOf } = words
  const colour = tone(s.frameMs, budgetMs)
  setClass(parts.dot, `t3s-dot ${colour}`)
  put(parts.fps, s.fps == null ? '—' : String(Math.round(s.fps)))
  put(parts.frame, format(s.frameMs, 'ms'))
  setClass(parts.frame, colour)
  put(parts.held, s.held ? labelOf('summary.held') : '')
  put(parts.last, s.gpuLast ? labelOf('summary.last') : '')
  put(parts.asked, askedTag(words, ask))
  // On a page of several worlds: the first made is the main view, the others are worlds.
  put(
    parts.worldTag,
    s.worldCount > 1
      ? `${labelOf(s.worldIndex === 0 ? 'summary.mainView' : 'summary.world')} · ${s.worldIndex + 1}/${s.worldCount}`
      : '',
  )
  setTitle(
    parts.tags,
    [parts.held, parts.last, parts.asked, parts.worldTag]
      .map((tag) => tag.textContent)
      .filter(Boolean)
      .join(' · '),
  )
  put(parts.cpuHead, format(s.cpuMs, 'ms'))
  put(parts.gpuHead, format(s.gpuNowMs, 'ms'))
  setClass(parts.gpuHead, tone(s.gpuNowMs, budgetMs))
  put(parts.clock, clockText(s.image, s.imageAtMs))
}

/** Writes a summary line's value: `text`, or a dim dash where it has none. */
function putValue(value: HTMLElement, text: string | null) {
  put(value, text ?? '—')
  setClass(value, text === null ? 't3s-none' : '')
}

/** The screen line, like the others: the display's rate, its refresh `refreshMs`, and the
 *  refreshes a typical image stays; the tooltip holds the distribution. */
function renderScreen(
  { label, value, line }: PanelParts['lines'][SummaryLine],
  { word, labelOf }: PanelWords,
  s: Summary,
  refreshMs: number,
) {
  const key = 'summary.screen'
  const n = s.refreshesPerImage
  put(label, fill(labelOf(key), { hz: Math.round(1000 / refreshMs) }))
  putValue(value, n === null ? null : fill(labelOf('summary.screenValue'), { n }))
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
  setTitle(line, [word(key, 'hint'), shares.join(' · ')].filter(Boolean).join(' '))
}

/** The lines whose value is a time (`timeText`), the saving's among them. */
type TimeLine = Exclude<SummaryLine, 'screen' | 'bound' | 'leftOut' | 'still'>

/** The time of each time line but the saving's, by line. */
type LineTimes = Readonly<Record<Exclude<TimeLine, 'toNext'>, number | null>>

/** A time line's value: its milliseconds (`times`); the saving that lands an image one refresh
 *  sooner with the rate it buys; none where it was not measured. */
function timeText(id: TimeLine, s: Summary, times: LineTimes, { labelOf }: PanelWords) {
  if (id !== 'toNext') return times[id] === null ? null : `${format(times[id], 'ms')} ms`
  if (s.toNextRefreshMs === null) return null
  const rate = s.rateAtNextRefresh === null ? '—' : String(Math.round(s.rateAtNextRefresh))
  return `${format(s.toNextRefreshMs, 'ms')} ms → ${rate} ${labelOf('unit.fps')}`
}

/** The pace's refusal of one refresh fewer, where the pace bound the frame
 *  (`TimeWindow.cadence.pace.refusal`). */
const paceRefusal = ({ bound, cadence }: Summary['details']) =>
  bound === 'pace' ? (cadence?.pace?.refusal ?? null) : null

/** What bound the frame (`details.bound`), the pace's rule beside it where the pace did. */
function boundText({ labelOf }: PanelWords, s: Summary) {
  const { bound } = s.details,
    refusal = paceRefusal(s.details)
  if (!bound) return null
  return refusal
    ? `${labelOf('bound.pace')} · ${labelOf(`paceRule.${refusal.rule}`)}`
    : labelOf(`bound.${bound}`)
}

/** The refreshes skipped per image drawn (`leftOut`) and what left the most out (`leftOutBy`). */
function leftOutText({ labelOf }: PanelWords, s: Summary) {
  if (s.leftOut === null) return null
  const count = fill(labelOf('summary.leftOutValue'), { n: s.leftOut.toFixed(1) })
  return s.leftOutBy ? `${count} · ${labelOf(`bound.${s.leftOutBy}`)}` : count
}

/** A summary line's value but the screen's and the still's. */
function lineText(
  id: Exclude<SummaryLine, 'screen' | 'still'>,
  s: Summary,
  times: LineTimes,
  words: PanelWords,
) {
  if (id === 'bound') return boundText(words, s)
  if (id === 'leftOut') return leftOutText(words, s)
  return timeText(id, s, times, words)
}

/** The pace's rule said with its numbers (`paceRule.<rule>`), where the pace bound the frame. */
function ruleDetails({ word }: PanelWords, s: Summary) {
  const refusal = paceRefusal(s.details),
    share = s.details.cadence?.pace?.lateShare ?? null
  if (!refusal) return []
  return [
    fill(word(`paceRule.${refusal.rule}`, 'hint'), {
      need: format(refusal.needMs, 'ms'),
      have: format(refusal.haveMs, 'ms'),
      n: refusal.refreshes,
      delay: refusal.delay,
      frames: refusal.frames ?? '—',
      share: share === null ? '—' : Math.round(share * 100),
    }),
  ]
}

/** The pace as it stood at the window's last frame (`detail.pace`). */
function paceDetail(labelOf: PanelWords['labelOf'], pace: PaceWindow) {
  const { reading, lateShare } = pace
  return fill(labelOf('detail.pace'), {
    spacing: pace.spacing.toFixed(2),
    low: pace.spacingLow.toFixed(2),
    high: pace.spacingHigh.toFixed(2),
    delay: pace.delay,
    share: lateShare === null ? '—' : Math.round(lateShare * 100),
    gpu: format(reading.gpu, 'ms'),
    gpuMean: format(reading.gpuMean, 'ms'),
    cpu: format(reading.cpu, 'ms'),
    cpuMean: format(reading.cpuMean, 'ms'),
  })
}

/** What the refreshes skipped line's hint adds: the ticks read, drawn and given none, those left
 *  out by cause, the submits held, the device's answer, the pace (`TimeWindow.cadence`). */
function cadenceDetails({ labelOf }: PanelWords, s: Summary) {
  const c = s.details.cadence
  if (!c) return []
  const parts = [
    fill(labelOf('detail.ticks'), { ticks: c.ticks, drawn: c.drawn, missed: c.missed }),
    fill(labelOf('detail.leftOut'), c.leftOut),
  ]
  if (c.heldSubmits > 0)
    parts.push(
      fill(labelOf('detail.heldSubmits'), { n: c.heldSubmits, ms: format(c.heldSubmitMs, 'ms') }),
    )
  if (c.answerMs)
    parts.push(
      fill(labelOf('detail.answer'), {
        ms: format(c.answerMs.mean, 'ms'),
        late: format(c.answerLateMs?.mean ?? null, 'ms'),
      }),
    )
  if (c.pace) parts.push(paceDetail(labelOf, c.pace))
  return parts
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

/** What a summary line's hint adds to its words: each figure's precision, the clocks' steps, what
 *  the frame's own bound means (`StatsSummaryDetails`). */
function detailsOf(words: PanelWords, id: SummaryLine, s: Summary): string[] {
  const { cpu, idle, cpuClockMs, bound } = s.details
  if (id === 'frame') return frameDetails(words, s)
  if (id === 'gpu') return gpuDetails(words, s)
  if (id === 'cpu') {
    const parts = cpu ? [detailText({ n: cpu.n, boundMs: cpu.boundMs })] : []
    if (cpuClockMs !== null)
      parts.push(fill(words.labelOf('detail.cpuClock'), { us: microseconds(cpuClockMs) }))
    return parts
  }
  if (id === 'gpuIdle' && idle) return [detailText({ n: idle.n, boundMs: idle.boundMs })]
  if (id === 'bound' && bound)
    return [words.word(`bound.${bound}`, 'hint'), ...ruleDetails(words, s)]
  if (id === 'leftOut') return cadenceDetails(words, s)
  return []
}

/** A line's hint: its words, then what `detailsOf` adds. */
function hintOf(
  words: PanelWords,
  id: SummaryLine,
  s: Summary,
  said = words.word(`summary.${id}`, 'hint'),
) {
  return [said, ...detailsOf(words, id, s)].filter(Boolean).join(' · ')
}

/** The summary block, line by line, every line always laid out so the block keeps its height: a
 *  line without a value a dim dash — the still line's while an image is drawn, a time not
 *  measured —, a still view saying so on its own line (`nothing drawn`); the screen's on the
 *  display's refresh, `refreshMs`. */
function renderSummary(parts: PanelParts, words: PanelWords, s: Summary, refreshMs: number) {
  const { word, labelOf } = words
  // The times of the lines, once a render.
  const times: LineTimes = {
    frame: s.frameMs,
    gpu: s.gpuMs,
    cpu: s.cpuMs,
    wait: s.waitMs,
    gpuIdle: s.gpuIdleMs,
  }
  for (const id of SUMMARY_LINES) {
    const entry = parts.lines[id]
    if (id === 'screen') {
      renderScreen(entry, words, s, refreshMs)
      continue
    }
    const { label, value, line } = entry
    const key = `summary.${id}`
    put(
      label,
      id === 'gpu' && s.gpuLast ? `${labelOf(key)} · ${labelOf('summary.last')}` : labelOf(key),
    )
    if (id === 'still') {
      putValue(value, s.held ? labelOf('summary.stillValue') : null)
      setTitle(
        line,
        s.held ? `${word(key, 'hint')} ${word('summary.stillValue', 'hint')}` : word(key, 'hint'),
      )
    } else {
      // What held the frame is the instrument's own answer (`details.bound`), the Overview's too.
      putValue(value, lineText(id, s, times, words))
      setTitle(line, hintOf(words, id, s))
    }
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
 * The panel's drawing of one report: the header always; folded, nothing more of the panel. Open:
 * the panel's own controls, the sparkline and its budget, the image strip, the summary, the
 * instruments' controls. The details window, while open, draws the report as well, whatever the
 * panel's fold. The budget is the frame time the loop aimed its images at (`Summary.budgetMs`: the
 * frame cap's interval or the render scale's aim), the display's refresh where none is known.
 */
export function createRenderer(context: RenderContext) {
  const { parts, words, layout, spark, strip, collector, state, details } = context
  return (report: StatsReport) => {
    const { summary: s } = report
    const refreshMs = s.refreshMs ?? FALLBACK_REFRESH_MS,
      budgetMs = s.budgetMs ?? refreshMs
    renderHeader(parts, words, s, budgetMs, collector.ask)
    parts.panel.removeAttribute('data-empty')
    details.render(report, budgetMs)
    if (layout.compact) return
    renderTools(parts.tools, words, collector.watched())
    spark.draw(budgetMs)
    strip.draw()
    put(parts.budget, ` ${words.labelOf('summary.budget')} ${format(budgetMs, 'ms')}`)
    renderSummary(parts, words, s, refreshMs)
    renderControls(parts.controls, words, collector, state)
  }
}
