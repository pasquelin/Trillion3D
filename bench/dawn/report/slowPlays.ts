// A play whose segment ran slow while the others did not: the GPU is shared and a slice of a play
// has been seen to run 2.5 times slower with the gauge idle, which the plays' agreement guard does
// not see once the median of the plays absorbs it. A segment whose frame time (p50) is more than
// `SLOW_RATIO` times the median of the same segment in the other plays is flagged, and its play is
// played again.
import { quantileOf } from '../../../packages/math/src/scalar/quantile.ts'
import { countBy } from '../../../packages/math/src/sequence/counts.ts'

/** How many times slower than the other plays' median a segment is called slow. */
export const SLOW_RATIO = 1.5

/** What the flag needs of a play: its measured segments' frame p50, and the gauge through each. */
export type SlowCandidate = {
  segments: readonly {
    name: string
    measured: boolean
    gauge: { median: number; max: number; n: number } | null
    numbers: { gpuMs: { median: number } | null }
  }[]
}

/** One slow segment of one play: its p50, the others' median, their ratio, the gauge through it. */
export type SlowSegment = {
  play: number
  segment: string
  ms: number
  othersMs: number
  ratio: number
  gauge: SlowCandidate['segments'][number]['gauge']
}

/** The slow segments of `plays`: each against the other plays' median (`quantileOf`, the lower of
 *  two), none where it has no other. */
export function slowSegments(plays: readonly SlowCandidate[]): SlowSegment[] {
  return plays.flatMap((play, k) =>
    play.segments.flatMap((segment, at) => {
      const ms = segment.numbers.gpuMs?.median
      const others = plays
        .filter((_, other) => other !== k)
        .map((other) => other.segments[at]?.numbers.gpuMs?.median)
        .filter((value): value is number => value !== undefined && Number.isFinite(value))
      if (!segment.measured || ms === undefined || !Number.isFinite(ms) || !others.length) return []
      const othersMs = quantileOf(others, 0.5)!
      const ratio = ms / othersMs
      return ratio > SLOW_RATIO
        ? [{ play: k, segment: segment.name, ms, othersMs, ratio, gauge: segment.gauge }]
        : []
    }),
  )
}

/** The play to play again: the one with most slow segments, none where none is slow. */
export function worstPlay(slow: readonly SlowSegment[]) {
  const by = new Map<number, number>()
  for (const { play } of slow) countBy(by, play, 1)
  return [...by].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
}
