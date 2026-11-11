// The verdict of an A/B in one play (`../runs/abPlay.ts`): laps of the scenario's moving segments
// alternate the two sides A B B A, so a drift of the machine across a block falls on both; each side's
// number is the mean of its laps, and the noise floor is read in the same play, from how far the laps
// of one side spread: the 99.9 % half-interval of B − A their pooled deviation gives. A difference
// inside the floor is noise, never a gain. A segment the GPU ran slower on every pass than its best —
// its clock lowered while the frames wait on a busy machine, another program on it — is no measure of a
// side: its lap is played again, and the segment left out where it stays so.
import { ms } from './reportText.ts'
import { spread } from './summary.ts'
import { maxOf } from '../../../packages/math/src/sequence/lists.ts'
import { table } from '../../core/table.ts'

export type Side = 'A' | 'B'

/** One segment of one lap: the frame's GPU and CPU time, median and 95th percentile, ms, and each
 *  pass's own GPU time per frame (its mean: a pass that runs on some frames costs its share). */
export type LapSegment = {
  name: string
  gpuP50: number
  gpuP95: number
  cpuP50: number
  cpuP95: number
  passes: Record<string, number>
}

/** One timed lap: its side, the machine's 1-minute load at its start and end, the tries it took to run
 *  on a steady GPU (`lapSlowness`), its segments. */
export type Lap = { side: Side; loads: [number, number]; tries: number; segments: LapSegment[] }

/** A lap whose passes run, at their median, this much slower than the fastest any lap ran them is
 *  unsteady: the GPU's state weighs in it, not the side. */
export const UNSTEADY = 1.25
/** A pass shorter than this, ms, says nothing of the GPU's speed: its time is its launches. */
const SPEED_LEAST_MS = 0.05

const passKeyOf = (segment: string, pass: string) => `${segment}\u0000${pass}`

/** The fastest each pass of each segment ran over `laps`, ms. */
export function fastestPasses(laps: readonly Lap[]) {
  const fastest = new Map<string, number>()
  for (const { segments } of laps)
    for (const { name, passes } of segments)
      for (const [pass, ms] of Object.entries(passes))
        if (Number.isFinite(ms))
          fastest.set(passKeyOf(name, pass), Math.min(fastest.get(passKeyOf(name, pass)) ?? ms, ms))
  return fastest
}

/** How much slower than `fastest` a segment ran its passes: the median, over the passes long enough
 *  to tell, of each one's time over its fastest. A switch moves some passes; a slower GPU moves them
 *  all, and only it moves the median. */
export function segmentSlowness(
  { name, passes }: LapSegment,
  fastest: ReadonlyMap<string, number>,
) {
  const ratios = Object.entries(passes).flatMap(([pass, ms]) => {
    const best = fastest.get(passKeyOf(name, pass))
    return best !== undefined && best >= SPEED_LEAST_MS && Number.isFinite(ms) ? [ms / best] : []
  })
  return spread(ratios)?.median ?? 1
}

/** A lap's slowness: its slowest segment's. */
export const lapSlowness = (lap: Lap, fastest: ReadonlyMap<string, number>) =>
  maxOf(lap.segments.map((segment) => segmentSlowness(segment, fastest)))

/** The laps with only the segments the GPU ran steady (`UNSTEADY`), against the fastest any of
 *  `laps` ran each pass; a lap left with none is left out. */
export function steadyLaps(laps: readonly Lap[]) {
  const fastest = fastestPasses(laps)
  return laps
    .map((lap) => ({
      ...lap,
      segments: lap.segments.filter((segment) => segmentSlowness(segment, fastest) <= UNSTEADY),
    }))
    .filter((lap) => lap.segments.length)
}

/** The segments' names over `laps`, in the order they are played. */
const segmentNames = (laps: readonly Lap[]) => [
  ...new Set(laps.flatMap((lap) => lap.segments.map((segment) => segment.name))),
]

/** The sides of the timed laps, in order: A B B A, `rounds` times. */
export const lapOrder = (rounds: number): Side[] =>
  Array.from({ length: rounds }, (): Side[] => ['A', 'B', 'B', 'A']).flat()

/** Two-sided 99.9 % Student quantiles by degrees of freedom 1…30; the normal's beyond. Strict, as a
 *  verdict reads a row per pass: by chance alone one row in a thousand passes its floor. */
const T999 = [
  636.62, 31.599, 12.924, 8.61, 6.869, 5.959, 5.408, 5.041, 4.781, 4.587, 4.437, 4.318, 4.221, 4.14,
  4.073, 4.015, 3.965, 3.922, 3.883, 3.85, 3.819, 3.792, 3.768, 3.745, 3.725, 3.707, 3.69, 3.674,
  3.659, 3.646,
]

const mean = (values: readonly number[]) => values.reduce((sum, v) => sum + v, 0) / values.length

/** B − A of one number, each side's laps given: the means, their difference, the noise floor (the
 *  99.9 % half-interval of the difference from the laps' spread about their own side's mean), and
 *  whether the difference lies inside it. `null` where a side has fewer than two laps with a number. */
export function difference(a: readonly number[], b: readonly number[]) {
  const [x, y] = [a.filter(Number.isFinite), b.filter(Number.isFinite)]
  if (x.length < 2 || y.length < 2) return null
  const [aMs, bMs] = [mean(x), mean(y)]
  const squares = [...x.map((v) => v - aMs), ...y.map((v) => v - bMs)].reduce(
    (s, d) => s + d * d,
    0,
  )
  const freedom = x.length + y.length - 2
  const deviation = Math.sqrt(squares / freedom)
  const floorMs = (T999[freedom - 1] ?? 3.291) * deviation * Math.sqrt(1 / x.length + 1 / y.length)
  const diffMs = bMs - aMs
  return { aMs, bMs, diffMs, floorMs, inside: Math.abs(diffMs) <= floorMs }
}
export type Difference = NonNullable<ReturnType<typeof difference>>

/** One row of the verdict: a segment's number — the frame's or a pass's —, B − A against its floor. */
export type VerdictRow = { segment: string; row: string; pass: boolean } & Difference

/** The verdict's rows: per segment, the frame's GPU time at the median and the 95th percentile, then
 *  every pass whose difference passes its floor (a pass a side does not run costs it nothing there). */
export function verdictRows(laps: readonly Lap[]): VerdictRow[] {
  const of = (side: Side) => laps.filter((lap) => lap.side === side)
  return segmentNames(laps).flatMap((segment) => {
    const at = (side: Side) => of(side).map((lap) => lap.segments.find((s) => s.name === segment))
    const [a, b] = [at('A'), at('B')]
    const rows: VerdictRow[] = []
    const add = (row: string, read: (s: LapSegment | undefined) => number, pass = false) => {
      const found = difference(a.map(read), b.map(read))
      if (found && (!pass || !found.inside)) rows.push({ segment, row, pass, ...found })
    }
    add('frame GPU p50', (s) => s?.gpuP50 ?? Number.NaN)
    add('frame GPU p95', (s) => s?.gpuP95 ?? Number.NaN)
    const passes = new Set([...a, ...b].flatMap((s) => Object.keys(s?.passes ?? {})))
    for (const pass of passes) add(pass, (s) => (s ? (s.passes[pass] ?? 0) : Number.NaN), true)
    return rows
  })
}

/** A row's verdict in words: inside its floor it is noise, whatever its sign. */
export const verdictWord = ({ diffMs, inside }: Difference) =>
  inside ? 'inside the noise' : diffMs < 0 ? 'B FASTER' : 'B SLOWER'

/** One pose's image, A's against B's: the pixels that differ, the largest step of a channel, and
 *  whether the engine held each side's view still when it was read. */
export type PoseImage = {
  pose: string
  pixels: number
  differing: number
  largestStep: number
  held: [boolean, boolean]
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
export function verdictText(rows: readonly VerdictRow[]) {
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

/** The A/B's report as Markdown: the play, each lap's loads, each side's numbers, the verdict, the images. */
export function abPlayText(header: AbHeader, played: readonly Lap[], images: readonly PoseImage[]) {
  const { page, scenario, commit, setting, values, rounds } = header
  const fastest = fastestPasses(played)
  const laps = steadyLaps(played)
  const sides = (['A', 'B'] as const).map((side) => laps.filter((lap) => lap.side === side))
  const segments = segmentNames(played)
  const sideRows = segments.flatMap((name) =>
    sides.map((own, k) => {
      const of = (read: (s: LapSegment) => number) =>
        mean(
          own
            .map((lap) => lap.segments.find((s) => s.name === name))
            .flatMap((s) => (s ? [read(s)] : []))
            .filter(Number.isFinite),
        )
      return [
        name,
        k ? 'B' : 'A',
        ms(
          of((s) => s.gpuP50),
          3,
        ),
        ms(
          of((s) => s.gpuP95),
          3,
        ),
        ms(
          of((s) => s.cpuP50),
          3,
        ),
        ms(
          of((s) => s.cpuP95),
          3,
        ),
      ]
    }),
  )
  const rows = verdictRows(laps)
  return [
    `# A/B in one play — ${page}, scenario ${scenario}, ${setting}`,
    '',
    `Engine at ${commit}. A: ${setting} = ${JSON.stringify(values[0])}; B: ${JSON.stringify(values[1])}. One load (ready after ${ms(header.readySeconds, 1)} s), one untimed lap a side, then ${rounds} round(s) of timed laps A B B A over the moving segments (${segments.join(', ')}), each after the engine said the view settled on its side; ${ms(header.seconds, 0)} s in all.`,
    '',
    '## Laps',
    '',
    `Each timed lap: the machine's 1-minute load at its start → end, and per segment how much slower than the fastest any lap ran them it ran its passes, at their median. A lap with a segment past ×${UNSTEADY} is played again, three tries at most; a segment that stays so is left out of the verdict (\`out\`). Calibration copy ${ms(header.calibrationMs, 3)} ms.`,
    '',
    table(
      ['lap', 'side', 'load', 'slower than the fastest', 'tries'],
      played.map((lap, i) => [
        i + 1,
        lap.side,
        `${ms(lap.loads[0])} → ${ms(lap.loads[1])}`,
        lap.segments
          .map((segment) => {
            const slowness = segmentSlowness(segment, fastest)
            return `${segment.name} ×${ms(slowness)}${slowness > UNSTEADY ? ' out' : ''}`
          })
          .join(', '),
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
          `No verdict on ${name}: a side kept fewer than two laps of it the GPU ran steady.`,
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
            i.differing,
            i.pixels,
            i.largestStep,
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
        const per = (own: readonly Lap[], pass: string) =>
          mean(
            own.flatMap((lap) => {
              const segment = lap.segments.find((s) => s.name === name)
              return segment ? [segment.passes[pass] ?? 0] : []
            }),
          )
        const passes = [
          ...new Set(
            laps.flatMap((lap) =>
              Object.keys(lap.segments.find((s) => s.name === name)?.passes ?? {}),
            ),
          ),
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
