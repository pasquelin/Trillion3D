// A run's captures held to the truth (#1553): per camera, the mean LDR-FLIP of each play's capture
// against the camera's truth image, their median, and the spread between plays.
import { readFileSync } from 'node:fs'
import { decodePng } from '../../../packages/sdk-node/src/image/png.mts'
import { flipMean } from '../../runner/references/flip.ts'
import type { BenchReport } from '../report/merge.ts'
import { spread } from '../report/summary.ts'
import { voidOf } from '../report/voidPairs.ts'
import type { TruthRecord } from './record.ts'

/** A capture a play took, under its camera's name (`shotName`): along a segment, the frame it is
 *  of, and the world's poses there (`../capture/poses.ts`) — none in a run file older than them. */
export type Capture = {
  shot: string
  path: string
  frame?: number
  poses?: string
  phase?: string
  /** What the engine drew at the frame, and the first things the world could not draw
   *  (`../ghost/census.ts`). */
  census?: Record<string, number>
  refusals?: string[]
  /** The programs compiling as the image ended, none for a whole one: a comparison with it is void
   *  (`../report/voidPairs.ts`). */
  compiling?: readonly string[]
}

/** A camera whose truth the engine refused, with the failure as it named it (`takeTruth`). */
export type TruthRefusal = { shot: string; refused: string }

/** What one camera's plays came to against its truth. */
export interface ShotTruth {
  /** The camera (`shotName`). */
  shot: string
  /** The truth's commit, samples, seconds and frames to hold, from its record. */
  commit: string
  samples: number
  seconds: number
  framesToHold: number
  /** Mean LDR-FLIP error of each play's capture, 0 identical to 1; `null` where the pair is void
   *  (`voidOf`), left out of the median (`null` with none left) and of the spread. */
  flip: (number | null)[]
  median: number | null
  /** The most the plays' means differ, none with one play judged: the camera is frozen or replaced
   *  past 0.002. */
  spread: number | null
}

const read = (path: string) => decodePng(readFileSync(path))

/** The mean LDR-FLIP error of `test` against `truth`, both RGBA8 images of one size. */
function flipAgainst(truth: ReturnType<typeof read>, test: ReturnType<typeof read>) {
  if (truth.width !== test.width || truth.height !== test.height)
    throw new Error(
      `BENCH_TRUTH_SIZE: a capture of ${test.width}×${test.height} against a truth of ${truth.width}×${truth.height}`,
    )
  return flipMean(truth.rgba, test.rgba, truth.width, truth.height)
}

/**
 * Each camera the plays captured, held to its truth in `truths`: `plays` holds each play's captures
 * of one segment. A play that took no capture of a camera another took is refused by name, never
 * left out of the spread.
 */
export function judgeShots(
  plays: readonly (readonly Capture[] | undefined)[],
  truths: ReadonlyMap<string, TruthRecord>,
): ShotTruth[] {
  const shots = [...new Set(plays.flatMap((play) => (play ?? []).map(({ shot }) => shot)))]
  return shots.map((shot) => {
    const record = truths.get(shot)
    if (!record) throw new Error(`BENCH_TRUTH_MISSING: no truth of ${shot} was read`)
    const truth = read(record.image)
    const flip = plays.map((play, at) => {
      const capture = play?.find((taken) => taken.shot === shot)
      if (!capture)
        throw new Error(`BENCH_TRUTH_UNJUDGED: play ${at + 1} took no capture of ${shot}`)
      return voidOf(capture, record) ? null : flipAgainst(truth, read(capture.path))
    })
    const judged = flip.filter((mean) => mean !== null)
    const found = spread(judged)
    return {
      shot,
      commit: record.commit,
      samples: record.samples,
      seconds: record.seconds,
      framesToHold: record.framesToHold,
      flip,
      median: found?.median ?? null,
      spread: found && judged.length > 1 ? found.max - found.min : null,
    }
  })
}

/** `report` with each segment's `truth`: its cameras held to `truths` (`judgeShots`), none for a
 *  segment that captures nothing nor for a still view, which has none. A variant's segment is held
 *  to its camera's truth. */
export function withTruth(report: BenchReport, truths: ReadonlyMap<string, TruthRecord>) {
  return {
    ...report,
    segments: report.segments.map((segment) => ({
      ...segment,
      truth: segment.stand ? [] : judgeShots(segment.captures, truths),
    })),
  }
}
