// The verdict of an A/B in one play (`../runs/abPlay.ts`): laps of the scenario's moving segments
// alternate the two sides A B B A, so a drift of the machine across a block falls on both; each side's
// number is the mean of its laps, and the noise floor is read in the same play, from how far the laps
// of one side spread: the 99.9 % half-interval of B − A their pooled deviation gives. A difference
// inside the floor is noise, never a gain. A segment the GPU ran slower on every pass than its best —
// its clock lowered while the frames wait on a busy machine, another program on it — is no measure of a
// side: its lap is played again, and the segment left out where it stays so. A lap's segment with no
// GPU time to read (`Unread`) is absent from its rows, never a time of 0. The report: `abLapsText.ts`.
import type { FrameRecord } from '../capture/frames.ts'
import { benchPasses } from '../passes/benchPasses.ts'
import { heldAny } from './reportText.ts'
import { roundNumbers, spread } from './summary.ts'
import { maxOf } from '../../../packages/math/src/sequence/lists.ts'
import { mean } from '../../../packages/math/src/scalar/quantile.ts'

export type Side = 'A' | 'B'

/** Why a lap's segment has no GPU time to read, by the causes the A/B of two checkouts names
 *  (`ab.ts`): it held a frame empty (its times not to be read), drew none, or read none whole. */
type Unread = 'held a frame empty' | 'drew no frame' | 'no frame read whole'

/** One segment of one lap: the frame's GPU and CPU time, median and 95th percentile, ms, and each
 *  pass's own GPU time per frame (its mean: a pass that runs on some frames costs its share); why
 *  its GPU time is not read (`Unread`: its GPU numbers no number then, its passes none), or none. */
export type LapSegment = {
  name: string
  unread: Unread | null
  gpuP50: number
  gpuP95: number
  cpuP50: number
  cpuP95: number
  passes: Record<string, number>
}

/** One timed lap: its side, the machine's 1-minute load at its start and end, the tries it took to run
 *  on a steady GPU (`lapSlowness`), its segments. */
export type Lap = { side: Side; loads: [number, number]; tries: number; segments: LapSegment[] }

/** One segment of a lap, from its frames: the frame's GPU time over the frames read whole
 *  (`roundNumbers`), the CPU's over those drawn, each pass's own time (`benchPasses`) — none of them
 *  where it held a frame empty, no GPU time and no pass where it drew none or read none whole. */
export function lapSegment(name: string, frames: readonly FrameRecord[]): LapSegment {
  const numbers = roundNumbers(frames)
  const held = heldAny(numbers.heldEmpty)
  const unread: Unread | null = held
    ? 'held a frame empty'
    : !numbers.drawn
      ? 'drew no frame'
      : !numbers.gpuMs
        ? 'no frame read whole'
        : null
  const gpu = unread ? null : numbers.gpuMs
  const cpu = held ? null : numbers.cpuMs
  return {
    name,
    unread,
    gpuP50: gpu?.median ?? Number.NaN,
    gpuP95: gpu?.p95 ?? Number.NaN,
    cpuP50: cpu?.median ?? Number.NaN,
    cpuP95: cpu?.p95 ?? Number.NaN,
    passes: unread
      ? {}
      : Object.fromEntries(benchPasses(frames).map((pass) => [pass.name, pass.mean])),
  }
}

/** The segment `name` of `lap`, none where the lap left it out. */
export const segmentOf = (lap: Lap, name: string) => lap.segments.find((s) => s.name === name)

/** A lap's own time of `pass` in `segment`: 0 where it did not run it (it costs that lap nothing),
 *  no number where the lap has no such segment or did not read it (`LapSegment.unread`). */
export const passMs = (segment: LapSegment | undefined, pass: string) =>
  segment && !segment.unread ? (segment.passes[pass] ?? 0) : Number.NaN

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
export const segmentNames = (laps: readonly Lap[]) => [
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
type Difference = NonNullable<ReturnType<typeof difference>>

/** One row of the verdict: a segment's number — the frame's or a pass's —, B − A against its floor. */
export type VerdictRow = { segment: string; row: string; pass: boolean } & Difference

/** The verdict's rows: per segment, the frame's GPU time at the median and the 95th percentile, then
 *  every pass whose difference passes its floor (a pass a side does not run costs it nothing there);
 *  a lap with no such segment, or that did not read it, is absent from the segment's rows. */
export function verdictRows(laps: readonly Lap[]): VerdictRow[] {
  const of = (side: Side) => laps.filter((lap) => lap.side === side)
  return segmentNames(laps).flatMap((segment) => {
    const at = (side: Side) => of(side).map((lap) => segmentOf(lap, segment))
    const [a, b] = [at('A'), at('B')]
    const rows: VerdictRow[] = []
    const add = (row: string, read: (s: LapSegment | undefined) => number, pass = false) => {
      const found = difference(a.map(read), b.map(read))
      if (found && (!pass || !found.inside)) rows.push({ segment, row, pass, ...found })
    }
    add('frame GPU p50', (s) => s?.gpuP50 ?? Number.NaN)
    add('frame GPU p95', (s) => s?.gpuP95 ?? Number.NaN)
    const passes = new Set([...a, ...b].flatMap((s) => Object.keys(s?.passes ?? {})))
    for (const pass of passes) add(pass, (s) => passMs(s, pass), true)
    return rows
  })
}

/** A row's verdict in words: inside its floor it is noise, whatever its sign. */
export const verdictWord = ({ diffMs, inside }: Difference) =>
  inside ? 'inside the noise' : diffMs < 0 ? 'B FASTER' : 'B SLOWER'
