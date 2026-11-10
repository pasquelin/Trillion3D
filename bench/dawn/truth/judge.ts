// A run's captures held to the truth (#1553): per capturing segment, the mean LDR-FLIP of each
// play's capture against the segment's truth image, their median, and the spread between plays.
import { readFileSync } from 'node:fs'
import { mean } from '../../../packages/math/src/scalar/quantile.ts'
import { decodePng } from '../../../packages/sdk-node/src/image/png.mts'
import { flipMap } from '../../runner/references/flip.ts'
import type { BenchReport } from '../report/merge.ts'
import { spread } from '../report/summary.ts'
import type { TruthRecord } from './record.ts'

/** What a segment's plays came to against its truth. */
export interface SegmentTruth {
  /** The truth's commit, samples, seconds and frames to hold, from its record. */
  commit: string
  samples: number
  seconds: number
  framesToHold: number
  /** Mean LDR-FLIP error of each play's capture, 0 identical to 1. */
  flip: number[]
  median: number
  /** The most the plays' means differ: the camera is frozen or replaced past 0.002. */
  spread: number
}

const read = (path: string) => decodePng(readFileSync(path))

/** The mean LDR-FLIP error of `test` against `truth`, both RGBA8 images of one size. */
export function flipAgainst(truth: ReturnType<typeof read>, test: ReturnType<typeof read>) {
  if (truth.width !== test.width || truth.height !== test.height)
    throw new Error(
      `BENCH_TRUTH_SIZE: a capture of ${test.width}×${test.height} against a truth of ${truth.width}×${truth.height}`,
    )
  return mean(flipMap(truth.rgba, test.rgba, truth.width, truth.height))
}

/** `report` with each captured segment's `truth`: its plays' FLIP against `truths`' images. A
 *  segment with no capture has none. */
export function withTruth(report: BenchReport, truths: ReadonlyMap<string, TruthRecord>) {
  return {
    ...report,
    segments: report.segments.map((segment) => {
      const record = truths.get(segment.name)
      const plays = segment.images.filter((path): path is string => !!path)
      if (!record || !plays.length) return { ...segment, truth: null }
      const truth = read(record.image)
      const flip = plays.map((path) => flipAgainst(truth, read(path)))
      const found = spread(flip)!
      const judged: SegmentTruth = {
        commit: record.commit,
        samples: record.samples,
        seconds: record.seconds,
        framesToHold: record.framesToHold,
        flip,
        median: found.median,
        spread: found.max - found.min,
      }
      return { ...segment, truth: judged }
    }),
  }
}

/** The report judged against truths: the plays' type with each segment's `truth`. */
export type JudgedReport = ReturnType<typeof withTruth>
