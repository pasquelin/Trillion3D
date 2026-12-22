// The record of a truth image and what a run may judge against it (#1553): the page, the scenario
// and a digest of its content, the display, the feature switches, the profile and the page's
// switches it was drawn for, refused by name when they differ; the commit it was drawn at is
// reported, never refused (a candidate is judged against its base's truth). A truth is one camera:
// a segment's last frame, or each shot along a parity path.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'
import type { ReferenceSettings } from './settings.ts'
import type { CameraRecord } from '../capture/cameraRecord.ts'
import type { BenchOptions } from '../runs/options.ts'
import type { Scenario } from '../runs/scenario.ts'
import { shotFrames } from '../runs/shots.ts'
import { qualityAsked } from '../runs/benchQuality.ts'

type Display = { width: number; height: number; ratio: number }

/** What a run says of itself, to be judged against a truth: what draws the camera's image. */
export interface TruthSubject {
  page: string
  scenario: string
  /** A digest of the scenario's content: its segments, poses, paths and frames. */
  digest: string
  display: Display
  featuresOff: string[]
  profile: string
  switches: string[]
  /** The page's search the switches make. */
  search: string
  /** A ghost's reference alone: the quality preset (`BENCH_QUALITY`) with the groups' levels set
   *  over it (`BENCH_QUALITY_GROUPS`, `qualityAsked`) and the settings groups (`BENCH_WORLD`) the
   *  play ran at, which the live play runs at too. */
  quality?: string | null
  world?: string | null
}

/** What a truth's record holds. */
export interface TruthRecord extends TruthSubject {
  /** The segment and the camera of it (`shotName`) the truth is of. */
  segment: string
  shot: string
  commit: string
  /** Samples a pixel the capture accumulated. */
  samples: number
  /** The preset and the maxima it was drawn with (`settings.ts`). */
  settings: ReferenceSettings
  /** Seconds the capture took, the hold and the samples. */
  seconds: number
  /** Frames and seconds the view took to hold before the samples. */
  framesToHold: number
  secondsToHold: number
  /** The PNG of the truth, beside the record. */
  image: string
  /** The world's poses at the frame (`../capture/poses.ts`): a live play's capture of the camera
   *  bears its own, the same where the two plays reached the same world. */
  poses?: string
  /** What the engine drew at that frame, and the first things the world could not draw
   *  (`../ghost/census.ts`); none in a record older than them. */
  census?: Record<string, number>
  refusals?: string[]
  /** The programs compiling as its image ended, none for a whole one: a comparison with it is void
   *  (`../report/voidPairs.ts`). */
  compiling?: readonly string[]
  /** The camera it was drawn from, and its depth in metres where a window's mask reads it
   *  (`depthView.ts`). */
  camera?: CameraRecord
  depth?: string
}

/** What a truth is judged against: what the run plays, on what; a ghost's reference, at what
 *  quality and settings as well. */
export const truthSubject = (
  options: BenchOptions,
  env: NodeJS.ProcessEnv = process.env,
): TruthSubject => ({
  page: options.name,
  scenario: options.scenario.name,
  digest: createHash('sha256').update(JSON.stringify(options.scenario)).digest('hex'),
  display: options.display,
  featuresOff: options.featuresOff,
  profile: options.profileName,
  switches: options.switches,
  search: options.search,
  ...(options.ghost ? { quality: qualityAsked(env), world: env.BENCH_WORLD ?? null } : {}),
})

/** A name as a file name's part. */
const slug = (name: string) => name.replace(/\W+/g, '-')

/** The camera of `segment` a capture is of: the segment's last frame, or frame `frame` of its
 *  parity path. A canvas capture and a truth of one camera bear its name. */
export const shotName = (segment: string, frame?: number) =>
  frame === undefined ? slug(segment) : `${slug(segment)}-f${String(frame).padStart(5, '0')}`

/** The cameras a run draws references of, each segment's: its last frame, each shot of its path,
 *  or in a ghost run (`planned`) each frame its plan captures; none of a still view (`stand`),
 *  whose frames are held to one another. */
export const capturedShots = (scenario: Scenario, planned = false) =>
  scenario.segments
    .filter((segment) => segment.capture && !segment.stand)
    .flatMap((segment) => {
      const frames = shotFrames(segment, planned)
      return frames
        ? frames.map((frame) => shotName(segment.name, frame))
        : [shotName(segment.name)]
    })

/** Where `--truth` writes when no `--truth-dir` is given: beside the repository's other kept
 *  references, never under `.mesure/out` (deleted once its numbers are posted), one folder a page,
 *  scenario and commit — a truth drawn again at another commit keeps the one before. */
export const defaultTruthDir = (page: string, scenario: string, commit: string, dirty: boolean) =>
  join(
    REPOSITORY_ROOT,
    '.mesure',
    'truth',
    `${page}-${scenario}`,
    `${commit.slice(0, 10)}${dirty ? '-dirty' : ''}`,
  )

/** The file stem of a camera's truth in a truth folder. */
export const truthStem = (dir: string, shot: string) => join(dir, shot)

/** Writes the record of a camera's truth beside its image. */
export function writeTruthRecord(dir: string, record: TruthRecord) {
  writeFileSync(`${truthStem(dir, record.shot)}.json`, JSON.stringify(record, null, 1))
}

/** The truth of `shot` in `dir`: its record and the path of its image. A truth that is not there
 *  is refused by name. */
export function readTruthRecord(dir: string, shot: string): TruthRecord {
  const stem = truthStem(dir, shot)
  if (!existsSync(`${stem}.json`) || !existsSync(`${stem}.png`))
    throw new Error(`BENCH_TRUTH_MISSING: no truth of ${shot} in ${dir}`)
  return { ...JSON.parse(readFileSync(`${stem}.json`, 'utf8')), image: `${stem}.png` }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** Refuses, by name, a truth drawn for another subject than the run's (`TruthSubject`, each key).
 *  Its commit is no cause: the record carries it for the report. */
export function checkTruth(record: TruthRecord, subject: TruthSubject) {
  const kind = record.settings?.name === 'ghost' ? 'GHOST' : 'TRUTH'
  for (const key of Object.keys(subject) as (keyof TruthSubject)[])
    if (!same(record[key], subject[key]))
      throw new Error(
        `BENCH_${kind}_${key.toUpperCase()}: the reference of ${record.shot} was drawn for ${key} ` +
          `${JSON.stringify(record[key])}, this run plays ${JSON.stringify(subject[key])}`,
      )
}

/** The truths a run is judged against, one for each camera it captures (`capturedShots`), or the
 *  references a ghost run is held to, one for each frame its plans capture: read from `dir` and
 *  checked against the run before any play (`checkTruth`). */
export function loadTruths(dir: string, options: BenchOptions) {
  const subject = truthSubject(options)
  return new Map(
    capturedShots(options.scenario, Boolean(options.ghost)).map((shot) => {
      const record = readTruthRecord(dir, shot)
      checkTruth(record, subject)
      return [shot, record] as const
    }),
  )
}
