// A bench report as Markdown: what was played and how, each segment's frame (GPU, CPU, hitches,
// stability, same images), the truths and the ghost measure it was held to, its GPU by stage and
// pass and its commands, the CPU by engine step and by function, the engine's counters, and what
// went wrong.
import { table } from '../../core/table.ts'
import { MIB } from '../../../packages/math/src/constants.ts'
import { sum } from '../../../packages/math/src/scalar/quantile.ts'
import { REFRESH_MS } from '../capture/frames.ts'
import type { BenchReport } from './merge.ts'
import type { BenchPlay } from '../runs/play.ts'
import { insightsText, type Insights } from './insights.ts'
import { segmentDetail } from './segmentText.ts'
import type { Spread } from './summary.ts'
import { truthRefusals, truthSection } from '../truth/truthText.ts'
import { ghostSection } from './ghostText.ts'
import { voidSection } from './voidPairs.ts'
import type { GhostBlock } from './ghostRun.ts'

/** A segment's census as its table cell: nodes · clusters · triangles · refused, `—` where none was
 *  read. */
const drawnScene = (census: Record<string, number> | undefined) =>
  census
    ? [census.nodes, census.clusters, census.triangles, census.refused]
        .map((n) => n ?? '—')
        .join(' · ')
    : '—'

export const ms = (value: number | null | undefined, digits = 2) =>
  value === null || value === undefined || !Number.isFinite(value) ? '—' : value.toFixed(digits)
const range = (s: Spread | null) => (s ? `${ms(s.median)} (${ms(s.min)}–${ms(s.max)})` : '—')
/** The section of a report's `errors`, its plays': the GPU's and a failed physics'. */
export const errorLines = (errors: readonly string[]) => [
  '## Errors',
  '',
  ...(errors.length ? [...new Set(errors)].map((error) => `- ${error}`) : ['None.']),
  '',
]
/** The errors of an A/B's `plays`, each named by its side, said once a side. */
export const sideErrors = (plays: Record<'a' | 'b', readonly Pick<BenchPlay, 'errors'>[]>) =>
  (['a', 'b'] as const).flatMap((side) =>
    [...new Set(plays[side].flatMap(({ errors }) => errors))].map(
      (error) => `${side.toUpperCase()}: ${error}`,
    ),
  )
/** Bytes as mebibytes, `digits` decimals. */
export const mib = (bytes: number, digits = 0) => (bytes / MIB).toFixed(digits)
export const percent = (share: number | null) =>
  share === null ? '—' : `${(share * 100).toFixed(1)} %`

/** The frames per second a GPU time allows on a 120 Hz display, a frame that misses its refresh
 *  waiting for the next: the GPU alone, the browser's compositing not counted. */
const perSecond = (spanMs: number | null | undefined) =>
  spanMs ? (1000 / (Math.ceil(spanMs / REFRESH_MS - 1e-9) * REFRESH_MS)).toFixed(0) : '—'

type Segment = BenchReport['segments'][number]
/** Whether a segment's plays drew the same images: `—` when no two were compared. */
export const sameImages = (segment: Segment) =>
  segment.sameImages.length === 0
    ? '—'
    : segment.sameImages.every((d) => d && !('void' in d) && d.differentPixels === 0)
      ? 'identical'
      : segment.sameImages
          .map((d) => (d ? ('void' in d ? 'void' : `${d.differentPixels} px`) : '?'))
          .join(', ')

/** A play's frames held empty (`heldEmpty`) in all, `0` with none, else with each answer's. */
export function heldText(byAnswer: Readonly<Record<string, number>>) {
  const answers = Object.entries(byAnswer)
  const total = sum(Object.values(byAnswer))
  return total ? `${total} (${answers.map(([answer, n]) => `${answer} ${n}`).join(', ')})` : '0'
}

/** Each play's frames held empty, by answer: none for a run file older than them, `undefined` for
 *  a play merged from one, which counted nothing (#1574). */
export const heldOf = (
  segment: Segment,
): readonly (Readonly<Record<string, number>> | undefined)[] => segment.heldEmpty ?? []

/** A play's frames held empty as a report prints them (`heldText`): `?` for a play that counted
 *  none, never a measured `0`. */
export const heldCell = (byAnswer: Readonly<Record<string, number>> | undefined) =>
  byAnswer ? heldText(byAnswer) : '?'

/** Each play's programs asked, by label: none for a run file older than them, `undefined` for a
 *  play merged from one, which recorded none (#1574). */
export const programsOf = (segment: Segment): readonly (readonly string[] | undefined)[] =>
  segment.programsAsked ?? []

/** Whether a play held a frame empty (`heldEmpty`, by answer): its times are not to be read. */
export const heldAny = (byAnswer: Readonly<Record<string, number>> | undefined) =>
  !!byAnswer && Object.keys(byAnswer).length > 0

/** Whether any play of a segment held a frame empty (`heldAny`). */
export const heldEmpty = (segment: Segment) => heldOf(segment).some(heldAny)

/** The times of `segment`, struck through when it held a frame empty (`heldEmpty`). */
const timeCells = (segment: Segment, texts: string[]) =>
  heldEmpty(segment) ? texts.map((text) => `~~${text}~~`) : texts

/** The segments that ran slow in a play, each with the gauge through it: replayed, or still slow;
 *  none for a report older than them. */
function slowText(report: BenchReport) {
  const line = (one: BenchReport['replayed'][number]) =>
    `- play ${one.play + 1}, ${one.segment}: ${ms(one.ms)} ms against the plays’ median ${ms(one.medianMs)} ms (${one.ratio.toFixed(2)}×); GPU use through it, the bench’s own frames included: ${one.gauge ? `${one.gauge.median} % median, ${one.gauge.max} % highest, ${one.gauge.n} readings` : 'unread'}`
  const { replayed = [], slow = [] } = report
  return [
    ...(replayed.length
      ? ['SLOW SEGMENTS, their play played again and replaced:', ...replayed.map(line), '']
      : []),
    ...(slow.length
      ? ['STILL SLOW after the replays, not to be trusted:', ...slow.map(line), '']
      : []),
  ]
}

export function reportText(
  report: BenchReport & { ghost?: GhostBlock | null; anchor?: string | null },
  insights?: Insights,
) {
  const { bench } = report
  // A play the other programs kept the GPU busy around (`../machine/gpuBusy.ts`) is marked disturbed.
  const busy = report.gpuBusy
    .map((b) =>
      b.before
        ? `${b.before.median}→${b.after?.median ?? '?'} %${b.before.busy || b.after?.busy ? ' DISTURBED' : ''}`
        : '?',
    )
    .join(', ')
  const measured = report.segments.filter((segment) => segment.measured)
  const engine = report.engine as Record<string, unknown>
  const lines = [
    // A ghost run's anchor verdict first (`ghostAnchor.ts`): the look its images were held to.
    `# GPU bench — ${bench.page}, scenario ${bench.scenario}${bench.switches.length ? ` (${bench.switches.join(', ')})` : ''}${report.anchor ? ` — ${report.anchor}` : ''}`,
    '',
    `${bench.title} · engine ${bench.engine} at ${bench.commit.slice(0, 10)} “${bench.subject}”${bench.dirty ? ` with ${bench.dirty} UNCOMMITTED files` : ''} · ${bench.date} · ${bench.gpu} · Node ${bench.node} (Dawn, no browser)`,
    `Profile ${bench.profile}${bench.featuresOff.length ? ` without ${bench.featuresOff.join(', ')}` : ''}: ` +
      `display ${bench.display.width}×${bench.display.height} (density ${bench.display.ratio}), scale ${bench.scale}; ` +
      `${report.plays} plays in fresh processes. GPU taken by other programs, before→after each play: ${busy}.`,
    `Features: the adapter offers ${bench.features?.adapter.join(', ') || 'none'}; the device was granted ${bench.features?.device.join(', ') || 'none'}.`,
    `Calibration copy ${range(report.calibration)} ms (${ms(report.gbPerSecond?.median, 0)} GB/s); ready after ${range(report.readySeconds)} s.`,
    '',
    ...(insights ? insightsText(insights, report.machine) : []),
    '## Segments',
    '',
    table(
      [
        'segment',
        'GPU ms (plays)',
        'fps at 120 Hz',
        'booked sum ms',
        'engine GPU ms',
        'engine GPU idle ms',
        'main thread ms',
        'frame ms',
        'worst GPU · main thread ms',
        'hitches (frame)',
        'plays agree',
        'images',
        'drew',
        'held empty (answer)',
        'programs asked',
        'scene drawn (nodes · clusters · triangles · could not draw)',
      ],
      report.segments.map((s) => [
        (s.measured ? s.name : `${s.name} (unmeasured)`) + (heldEmpty(s) ? ' HELD EMPTY' : ''),
        ...timeCells(s, [
          range(s.gpuMs),
          perSecond(s.gpuMs?.median),
          ms(s.sumMs?.median),
          ms(s.engineGpuMs?.median),
          ms(s.engineGpuIdleMs?.median),
          ms(s.cpuMs?.median),
          ms(s.wallMs?.median),
          `${ms(s.worstGpuMs)} · ${ms(s.worstCpuMs)}`,
          s.hitchFrames
            .map((at) => (at.length ? `${at.length} at ${at.slice(0, 6).join(',')}` : '0'))
            .join(' · '),
        ]),
        `${percent(s.spread)} ${s.stable ? 'STABLE' : 'UNSTABLE'}`,
        sameImages(s),
        s.drawn.join(' · ') +
          (s.heldFrom.some((at) => at !== null) ? `, held from ${s.heldFrom.join(' · ')}` : ''),
        heldOf(s).map(heldCell).join(' · '),
        programsOf(s)
          .map((labels) => (labels ? labels.length : '?'))
          .join(' · '),
        // What the engine drew at the segment's end: a frame time is never read without it.
        drawnScene(s.census),
      ]),
    ),
    '',
    'GPU: the frame’s GPU time, the union of the spans of the passes stamped in the frame (a pass whose slot holds no stamp of its frame — it encoded nothing, or its timer was lost — is left out and listed under its segment), overlaps once. Booked sum: the passes’ booked times added (each segment’s detail sets them against the frame), which a stretch booked to no pass does not move. Engine GPU: the engine’s own timer. Engine GPU idle: the device’s idle before each image the engine sampled, from the image before it, at most (`FrameMetrics.gpuIdleMs`), beside the image’s time, never in it; `—` where the engine published none (no `timestamp-query`, no image sampled with the one before it), never a 0. Main thread: busy over the frame, long tasks after the image included — in Node it also holds Dawn waiting for the GPU, so read the engine’s own CPU in the function profile. Frame: the frame’s window, each frame waited for. Hitch: a frame twice the median.',
    'Held empty: the frames, per play, that drew nothing while the device still owed an answer (`FrameMetrics.heldOn`), each paced at the display’s period as a browser calls frames; a segment with any is marked HELD EMPTY and its times are struck through: not to be read. Programs asked: the pipelines the engine asked the device during the segment, per play (their labels in the segment’s detail).',
    '',
    ...slowText(report),
    ...voidSection(report.segments),
    ...truthRefusals(report.segments),
    ...truthSection(report.segments),
    ...ghostSection(report.ghost),
    '## GPU by segment',
    '',
    ...measured.flatMap(segmentDetail),
    '## CPU by engine step (profiled play)',
    '',
    report.cpuSteps
      ? '```\n' + JSON.stringify(report.cpuSteps, null, 1).slice(0, 4000) + '\n```'
      : 'Not profiled (`--cpu-profile`).',
    '',
    '## CPU by area (V8 samples, own time, profiled play)',
    '',
    report.cpuAreas
      ? table(
          ['area', 'ms per image', 'total ms'],
          report.cpuAreas.map((a) => [a.area, ms(a.perImageMs, 2), ms(a.selfMs, 0)]),
        )
      : 'Not profiled (`--cpu-profile`).',
    '',
    '## CPU by function (V8 samples, profiled play)',
    '',
    report.cpu
      ? table(
          ['function', 'where', 'self ms', 'total ms'],
          report.cpu.slice(0, 40).map((f) => [f.name, f.where, ms(f.selfMs, 1), ms(f.totalMs, 1)]),
        )
      : 'Not profiled (`--cpu-profile`).',
    '',
    '## Engine counters (last frame of the first play)',
    '',
    Object.entries(engine)
      .filter(([, value]) => typeof value === 'number' && value !== 0)
      .map(
        ([key, value]) =>
          `${key} ${key.endsWith('Bytes') ? `${mib(value as number, 2)} MiB` : ms(value as number, 3)}`,
      )
      .join(' · '),
    '',
    '## Images',
    '',
    ...report.segments.flatMap((s) =>
      s.shots.length
        ? s.shots.map((path) => `- ${s.name}: ${path}`)
        : s.images.filter(Boolean).map((path) => `- ${s.name}: ${path}`),
    ),
    '',
    ...errorLines(report.errors),
  ]
  return lines.join('\n')
}
