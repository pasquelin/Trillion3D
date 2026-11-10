// The record of a truth image and what a run may judge against it (#1553): the page, scenario,
// segment list and display it was drawn for, refused by name when they differ; the commit it was
// drawn at is reported, never refused (a candidate is judged against its base's truth).
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TRUTH_SETTINGS } from './settings.ts'

import type { BenchOptions } from '../runs/options.ts'

type Display = { width: number; height: number; ratio: number }

/** What a truth's record holds. */
export interface TruthRecord {
  page: string
  scenario: string
  /** The scenario's segments, in order. */
  segments: string[]
  segment: string
  display: Display
  commit: string
  /** Samples a pixel the capture accumulated. */
  samples: number
  /** The preset and the maxima it was drawn with (`settings.ts`). */
  settings: typeof TRUTH_SETTINGS
  /** Seconds the capture took, the hold and the samples. */
  seconds: number
  /** Frames the view took to hold before the samples. */
  framesToHold: number
  /** The PNG of the truth, beside the record. */
  image: string
}

/** What a run says of itself, to be judged against a truth. */
export type TruthSubject = Pick<TruthRecord, 'page' | 'scenario' | 'segments' | 'display'>

/** What a truth is judged against: the page, scenario, segments and display of the run. */
export const truthSubject = (options: BenchOptions): TruthSubject => ({
  page: options.name,
  scenario: options.scenario.name,
  segments: options.scenario.segments.map((segment) => segment.name),
  display: options.display,
})

/** The file stem of a segment's truth in a truth folder. */
export const truthStem = (dir: string, segment: string) => join(dir, segment.replace(/\W+/g, '-'))

/** Writes the record of `segment`'s truth beside its image. */
export function writeTruthRecord(dir: string, record: TruthRecord) {
  writeFileSync(`${truthStem(dir, record.segment)}.json`, JSON.stringify(record, null, 1))
}

/** The truth of `segment` in `dir`: its record and the path of its image. A truth that is not
 *  there is refused by name. */
export function readTruthRecord(dir: string, segment: string): TruthRecord {
  const stem = truthStem(dir, segment)
  if (!existsSync(`${stem}.json`) || !existsSync(`${stem}.png`))
    throw new Error(`BENCH_TRUTH_MISSING: no truth of segment ${segment} in ${dir}`)
  return { ...JSON.parse(readFileSync(`${stem}.json`, 'utf8')), image: `${stem}.png` }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** Refuses, by name, a truth drawn for another page, scenario, segment list or display than the
 *  run's. Its commit is no cause: the record carries it for the report. */
export function checkTruth(record: TruthRecord, subject: TruthSubject) {
  for (const key of ['page', 'scenario', 'segments', 'display'] as const)
    if (!same(record[key], subject[key]))
      throw new Error(
        `BENCH_TRUTH_${key.toUpperCase()}: the truth of ${record.segment} was drawn for ${key} ` +
          `${JSON.stringify(record[key])}, this run plays ${JSON.stringify(subject[key])}`,
      )
}

/** The truths a run is judged against, one for each segment it captures: read from `dir` and
 *  checked against the run before any play (`checkTruth`). */
export function loadTruths(dir: string, options: BenchOptions) {
  const subject = truthSubject(options)
  return new Map(
    options.scenario.segments
      .filter((segment) => segment.capture)
      .map((segment) => {
        const record = readTruthRecord(dir, segment.name)
        checkTruth(record, subject)
        return [segment.name, record] as const
      }),
  )
}
