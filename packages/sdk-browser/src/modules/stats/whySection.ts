import type {
  StatsDetail,
  StatsRow,
  StatsSection,
} from '../../../../sdk-core/src/modules/stats/report.ts'
import type { TimeImage, TimeWindow } from '../../../../sdk-core/src/diagnostic/frameTime.ts'
import type { WhyImage, WhyViewRole } from '../../diagnostic/why/types.ts'
import {
  DEVICE_ANSWERS,
  EVERY_IMAGE_TERMS,
  FRAME_VERDICTS,
  UNSETTLED_REASONS,
  WHY_CAUSES,
} from '../../diagnostic/why/names.ts'
import type { FrameMetrics } from '../../../../sdk-core/src/contracts/metrics.ts'
import { sum } from '../../../../math/src/scalar/quantile.ts'
import { saturate } from '../../../../math/src/scalar/reals.ts'
import { nanosecondsToMs } from '../../diagnostic/time/gpu/types.ts'
import { timeOf, WHY_COUNTS, type WhyTally } from './whyReader.ts'
import type { PanelCost } from './collect.ts'

// The rows of the `why` tab, built from the panel's tally of the why windows (`whyReader.ts`) only
// while the tab is read: the panel's own rows, a count, a time or a value in words each.

/** Each kind of count with its row (`words.ts` key), the engine's table of its names and the prefix
 *  of their words (`<prefix>.<name>`). */
const KINDS = [
  ['why.verdicts', FRAME_VERDICTS, 'verdict'],
  ['why.reasons', UNSETTLED_REASONS, 'reason'],
  ['why.terms', EVERY_IMAGE_TERMS, 'term'],
  ['why.causes', WHY_CAUSES, 'cause'],
] as const
/** The images held empty by answer, as a kind of count (`KINDS`) the engine keeps itself
 *  (`FrameMetrics.heldEmptyByAnswer`). */
const HELD_EMPTY = ['why.heldEmpty', DEVICE_ANSWERS, 'answer'] as const

const count = (key: string, value: number | null, extra?: Partial<StatsRow>): StatsRow => ({
  key,
  value,
  max: null,
  unit: 'count',
  share: null,
  ...extra,
})

/** A row of a time in ms, its precision in its hint (`detail`, a window's `TimeStat` or one
 *  image's bound); its highest when it is a window's. */
const ms = (
  key: string,
  value: number | null,
  detail?: (StatsDetail & { readonly max?: number }) | null,
): StatsRow => ({
  key,
  value,
  max: detail?.max ?? null,
  unit: 'ms',
  share: null,
  ...(value !== null && detail && { detail }),
})

/** A row whose value is words, `—` without. */
const said = (key: string, text: string | null | undefined): StatsRow =>
  count(key, null, text ? { text } : {})

/** A list as one value, none when empty. */
const listed = (names: readonly string[]) => (names.length ? names.join(', ') : null)

/**
 * The row of one kind of names (`KINDS`) of a role's counts: their sum, and under it every name of
 * the engine's table with its count — the counted first, the most counted first, then the ones
 * no image had, greyed; a name counted that the table lacks (a newer engine's) among the counted.
 * Each name is keyed by its words (`<prefix>.<name>`).
 */
function namedRow(
  [key, names, prefix]: (typeof KINDS)[number] | typeof HELD_EMPTY,
  counts: Readonly<Record<string, number>>,
) {
  const children = [...new Set([...names, ...Object.keys(counts)])]
    .map((name) => {
      const n = counts[name] ?? 0
      return count(`${prefix}.${name}`, n, { faint: n === 0 })
    })
    .sort((a, b) => b.value! - a.value!)
  return count(key, sum(children.map((row) => row.value!)), { children })
}

/** The main view's images held empty since its session opened, by the answer each was held on,
 *  the answer holding it now, the programs asked since its first image with the last one's
 *  label beside their count (words stand for a row's number: `StatsRow.text`), and the images of
 *  the session's views cut at their fills with the parts the queue took of them, from `last`, its
 *  last frame's metrics. */
function heldRows(last: FrameMetrics): StatsRow[] {
  const { programsAskedLate: late = null, lastProgramAskedLate: label } = last
  return [
    namedRow(HELD_EMPTY, last.heldEmptyByAnswer ?? {}),
    said('why.heldOn', last.heldOn),
    count('why.programsAskedLate', late, label ? { text: `${late} (${label})` } : {}),
    count('why.imagesCut', last.imagesCut ?? null),
    count('why.imageCutParts', last.imageCutParts ?? null),
  ]
}

/** The images of each view role read, under their sum. */
function rolesRow(tally: WhyTally) {
  const children = Object.entries(tally.counts).map(([role, counts]) =>
    count(`role.${role}`, sum(Object.values(counts!.verdicts))),
  )
  return count('why.roles', children.length ? sum(children.map((row) => row.value!)) : null, {
    children,
  })
}

/** The main view's convergence as two rows, a count against what it must reach (`WhyProgress`,
 *  `StatsRow.target`), the bar its share; greyed when the last window compared none. The history
 *  keeps counting once full: the panel says a count past its target reached. */
function progressRows({ progress, progressOld }: WhyTally): StatsRow[] {
  const bar = (key: string, value: number | null, of: number) =>
    value === null
      ? said(key, null)
      : count(key, value, {
          target: of,
          share: saturate(value / Math.max(of, 1)),
          faint: progressOld,
        })
  return [
    bar('why.sinceChange', progress?.sinceChange ?? null, progress?.forgetting ?? 0),
    bar('why.history', progress?.images ?? null, progress?.needed ?? 0),
  ]
}

/** The bound of each time of one image (`TimeImage`), ms, from the last time window's clocks:
 *  its interval and its CPU time one CPU clock step (two rAF or clock stamps), its GPU time and
 *  the work outside it the window's own bound (the timer's quantum once per pass summed), the wait
 *  the interval's and the busier processor's, the saving the bound processor's; `null` unknown. */
function imageBounds(time: TimeWindow | null, image: TimeImage | null) {
  if (!time || !image) return null
  const quantum = time.quantumNs === null ? null : nanosecondsToMs(time.quantumNs)
  const cpu = time.cpuClockMs,
    gpu = time.gpu.frame?.boundMs ?? quantum
  const busier = (image.gpuMs ?? -Infinity) > (image.cpuMs ?? -Infinity) ? gpu : cpu
  return {
    interval: cpu,
    cpu,
    gpu,
    outside: time.gpu.outside?.boundMs ?? quantum,
    wait: busier === null ? null : cpu + busier,
    toNext: image.bound === 'gpu' ? gpu : image.bound === 'cpu' ? cpu : null,
  }
}

/** One image's time row: its value, its bound in its hint (`n` 1). */
const imageMs = (
  key: string,
  value: number | null | undefined,
  boundMs: number | null | undefined,
) => ms(key, value ?? null, boundMs == null ? null : { n: 1, boundMs })

/** The rows of the image at `at` of `tally`'s (none before one): why it was drawn or held, then
 *  its time once read (`timeOf`), each with its bound (`imageBounds`, of the last time window). */
function imageRows(tally: WhyTally, at: number, window: TimeWindow | null): StatsRow[] {
  const image = tally.images[at] as WhyImage | undefined
  const time = image ? timeOf(tally.images, at, tally.times) : null
  const bound = imageBounds(window, time)
  return [
    count('image.frame', image?.frame ?? null),
    said('image.view', image && `${image.role} ${image.view}`),
    said('image.verdict', image?.verdict),
    said('image.because', image?.because),
    said('image.reasons', image && listed(image.reasons)),
    said('image.term', image?.term),
    said('image.causes', image && listed(image.causes)),
    said('image.answer', image?.answer),
    ms('image.retryInMs', image?.retryInMs ?? null),
    said('image.notDrawn', image?.notDrawn),
    imageMs('image.intervalMs', time?.intervalMs, bound?.interval),
    count('image.refreshes', time?.refreshes ?? null),
    said('image.bound', time?.bound),
    imageMs('image.cpuMs', time?.cpuMs, bound?.cpu),
    imageMs('image.gpuMs', time?.gpuMs, bound?.gpu),
    imageMs('image.outsideMs', time?.outsideMs, bound?.outside),
    imageMs('image.waitMs', time?.waitMs, bound?.wait),
    imageMs('image.toNextRefreshMs', time?.toNextRefreshMs, bound?.toNext),
  ]
}

/** What the instruments cost: the panel's own time a second (`n` its timed spans, each ± one CPU
 *  clock step), and the instrument's own CPU and GPU time a frame (`cpu.diagnostic`, the GPU's
 *  `diagnostic` stage). */
function costRows(time: TimeWindow | null, panel: PanelCost | null): StatsRow[] {
  const cpu = time?.cpu.diagnostic,
    gpu = time?.gpu.stages.diagnostic
  const clockMs = time?.cpuClockMs
  return [
    ms(
      'why.panelCost',
      panel?.ms ?? null,
      panel && clockMs !== undefined ? { n: panel.n, boundMs: panel.n * clockMs } : null,
    ),
    ms('why.instrumentCpu', cpu?.mean ?? null, cpu),
    ms('why.instrumentGpu', gpu?.mean ?? null, gpu),
  ]
}

/**
 * The `why` tab of the panel from `tally`: the images by view role, the frames read, the chosen
 * `role`'s verdicts, unsettled reasons, every-image terms and causes, the main view's images held
 * empty, programs asked late and images cut (`heldRows`, the `last` frame's metrics), its
 * convergence, the image the viewer points at on the strip (else the last) with its time, and
 * what the instruments cost (`time`, the panel's `panel`). Its total is the role's images.
 */
export function whySection(
  tally: WhyTally,
  role: WhyViewRole,
  time: TimeWindow | null,
  panel: PanelCost | null,
  last: FrameMetrics,
): StatsSection {
  const counts = tally.counts[role]
  const kinds = KINDS.map((kind, k) => namedRow(kind, counts?.[WHY_COUNTS[k]] ?? {}))
  const { frames, images, selected } = tally
  const pointed = selected ? images.lastIndexOf(selected) : -1
  return {
    id: 'why',
    total: counts ? kinds[0].value : null,
    unit: 'count',
    rows: [
      rolesRow(tally),
      said('why.frames', frames && `${frames.from}–${frames.to}`),
      ...kinds,
      ...heldRows(last),
      ...progressRows(tally),
      ...imageRows(tally, pointed < 0 ? images.length - 1 : pointed, time),
      ...costRows(time, panel),
    ],
  }
}
