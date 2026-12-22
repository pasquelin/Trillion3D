// The report of an A/B in one play (`../runs/abPlay.ts`), as Markdown: what was played, each timed
// lap's loads and slowness, each side's numbers, the verdict (`abLaps.ts`) and the images compared.
import { ms } from './reportText.ts'
import {
  fastestPasses,
  passMs,
  segmentNames,
  segmentOf,
  segmentSlowness,
  steadyLaps,
  UNSTEADY,
  verdictRows,
  verdictWord,
  type Lap,
  type LapSegment,
  type VerdictRow,
} from './abLaps.ts'
import { mean } from '../../../packages/math/src/scalar/quantile.ts'
import { table } from '../../core/table.ts'

/** One pose's image, A's against B's: the pixels that differ, the largest step of a channel, and
 *  whether the engine held each side's view still when it was read. */
export type PoseImage = {
  pose: string
  pixels: number
  differing: number
  largestStep: number
  held: [boolean, boolean]
  /** Why the pair is void, a side read while programs compiled (`voidOf`): its numbers unsaid. */
  void: string | null
}

/** What the A/B played: its switch, its sides' values, its rounds and segments. */
export type AbHeader = {
  page: string
  scenario: string
  commit: string
  setting: string
  values: [unknown, unknown]
  rounds: number
  readySeconds: number
  calibrationMs: number
  seconds: number
}

/** The verdict block: B − A per row against its floor. */
function verdictText(rows: readonly VerdictRow[]) {
  return table(
    ['segment', 'row', 'A ms', 'B ms', 'B − A ms', 'floor ms', 'verdict'],
    rows.map((r) => [
      r.segment,
      r.row,
      ms(r.aMs, 3),
      ms(r.bMs, 3),
      ms(r.diffMs, 3),
      ms(r.floorMs, 3),
      verdictWord(r),
    ]),
  )
}

/** The mean over `own`'s laps of what `read` gives of their segment `name`: a lap without it, or
 *  without that number, left out. */
const meanOf = (own: readonly Lap[], name: string, read: (s: LapSegment | undefined) => number) =>
  mean(own.map((lap) => read(segmentOf(lap, name))).filter(Number.isFinite))

/** The numbers of a segment each side's row gives: GPU then CPU, median then 95th percentile. */
const SIDE_NUMBERS = [
  (s: LapSegment | undefined) => s?.gpuP50 ?? Number.NaN,
  (s: LapSegment | undefined) => s?.gpuP95 ?? Number.NaN,
  (s: LapSegment | undefined) => s?.cpuP50 ?? Number.NaN,
  (s: LapSegment | undefined) => s?.cpuP95 ?? Number.NaN,
]

/** A timed lap's segment as the laps table says it: why it was not read, else how much slower than
 *  the fastest it ran its passes, `out` past `UNSTEADY`. */
function lapCell(segment: LapSegment, fastest: ReadonlyMap<string, number>) {
  if (segment.unread) return `${segment.name} ${segment.unread}`
  const slowness = segmentSlowness(segment, fastest)
  return `${segment.name} ×${ms(slowness)}${slowness > UNSTEADY ? ' out' : ''}`
}

/** The A/B's report as Markdown: the play, each lap's loads, each side's numbers, the verdict, the images. */
export function abPlayText(header: AbHeader, played: readonly Lap[], images: readonly PoseImage[]) {
  const { page, scenario, commit, setting, values, rounds } = header
  const fastest = fastestPasses(played)
  const laps = steadyLaps(played)
  const sides = (['A', 'B'] as const).map((side) => laps.filter((lap) => lap.side === side))
  const segments = segmentNames(played)
  const sideRows = segments.flatMap((name) =>
    sides.map((own, k) => [
      name,
      k ? 'B' : 'A',
      ...SIDE_NUMBERS.map((read) => ms(meanOf(own, name, read), 3)),
    ]),
  )
  const rows = verdictRows(laps)
  return [
    `# A/B in one play — ${page}, scenario ${scenario}, ${setting}`,
    '',
    `Engine at ${commit}. A: ${setting} = ${JSON.stringify(values[0])}; B: ${JSON.stringify(values[1])}. One load (ready after ${ms(header.readySeconds, 1)} s), one untimed lap a side, then ${rounds} round(s) of timed laps A B B A over the moving segments (${segments.join(', ')}), each after the engine said the view settled on its side; ${ms(header.seconds, 0)} s in all.`,
    '',
    '## Laps',
    '',
    `Each timed lap: the machine's 1-minute load at its start → end, and per segment how much slower than the fastest any lap ran them it ran its passes, at their median. A lap with a segment past ×${UNSTEADY} is played again, three tries at most; a segment that stays so is left out of the verdict (\`out\`), and so is one with no GPU time to read, said by why (it held a frame empty, drew none, or read none whole). Calibration copy ${ms(header.calibrationMs, 3)} ms.`,
    '',
    table(
      ['lap', 'side', 'load', 'slower than the fastest', 'tries'],
      played.map((lap, i) => [
        i + 1,
        lap.side,
        `${ms(lap.loads[0])} → ${ms(lap.loads[1])}`,
        lap.segments.map((segment) => lapCell(segment, fastest)).join(', '),
        lap.tries,
      ]),
    ),
    '',
    '## Each side, the mean of its laps',
    '',
    table(['segment', 'side', 'GPU p50 ms', 'GPU p95 ms', 'CPU p50 ms', 'CPU p95 ms'], sideRows),
    '',
    '## Verdict',
    '',
    'B − A of the means of each side’s laps (negative: B is faster). Floor: the 99.9 % half-interval of the difference from the spread of the laps of one side, measured in this play; a difference inside it is noise. The frame’s rows always, a pass’s row only where it moved past its floor.',
    '',
    verdictText(rows),
    '',
    ...segments
      .filter((name) => !rows.some((r) => r.segment === name))
      .map(
        (name) =>
          `No verdict on ${name}: a side kept fewer than two laps of it read on a steady GPU (the laps say why each was left out).`,
      ),
    '',
    ...(rows.length && !rows.some((r) => r.pass) ? ['No pass moved past its floor.', ''] : []),
    '## Image',
    '',
    images.length
      ? table(
          ['pose', 'differing pixels', 'of', 'largest step', 'held A', 'held B'],
          images.map((i) => [
            i.pose,
            i.void ?? i.differing,
            i.pixels,
            i.void ? '—' : i.largestStep,
            i.held[0] ? 'yes' : 'no',
            i.held[1] ? 'yes' : 'no',
          ]),
        )
      : 'No captured segment with a camera pose: no image compared.',
    '',
    '## Each pass, each side (mean of its laps, ms a frame)',
    '',
    table(
      ['segment', 'pass', 'A ms', 'B ms'],
      segments.flatMap((name) => {
        const per = (own: readonly Lap[], pass: string) => meanOf(own, name, (s) => passMs(s, pass))
        const passes = [
          ...new Set(laps.flatMap((lap) => Object.keys(segmentOf(lap, name)?.passes ?? {}))),
        ].sort((p, q) => per(sides[0], q) - per(sides[0], p))
        return passes.map((pass) => [
          name,
          pass,
          ms(per(sides[0], pass), 3),
          ms(per(sides[1], pass), 3),
        ])
      }),
    ),
    '',
  ].join('\n')
}
