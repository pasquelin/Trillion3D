// The ghost block of a run's report (#1598): how much the live image keeps a memory of what moved.
// The plays are first held to one world (`../truth/samePoses.ts`); each moving segment is then
// judged against its references, each still view against itself (`ghostJudge.ts`); every number
// by its name, each play's, their median and spread as the report's other numbers are; the
// medians held to the path's thresholds; and, with two plays or more, the A/A floor.
import { existsSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { keptFile } from '../runs/ghostFiles.ts'
import {
  baselineThresholds,
  checkThresholds,
  ghostNumbers,
  readThresholds,
  tightenThresholds,
  writeThresholds,
  type GhostReport,
} from '../ghost/thresholds.ts'
import {
  aaFloorOf,
  judgeGhost,
  type AaCapture,
  type AaFloor,
  type GhostPath,
  type GhostSegment,
  type GhostStill,
} from './ghostJudge.ts'
import { judgeThreads } from '../ghost/judgePool.ts'
import { poseMismatches, refuseOtherWorlds } from '../truth/samePoses.ts'
import { refuseOtherPhases } from '../capture/phase.ts'
import { shotName, type TruthRecord } from '../truth/record.ts'
import { spread } from './summary.ts'
import { wholeSegments } from './voidPairs.ts'

/** The worst frames of a path kept as pictures: the first play's. */
const KEPT_FRAMES = 4

/** A number of the ghost measure: each play's, their median, and the most they differ by (`null`
 *  with one play). */
interface GhostNumber {
  plays: (number | null)[]
  median: number
  spread: number | null
}

/** What a run's thresholds came to: set from this run where the path had none, else held to,
 *  each failure named, and lowered where asked (`--ghost-tighten`) and held. */
interface GhostThresholds {
  file: string
  set: boolean
  tightened: boolean
  failures: string[]
}

/** The ghost block of a report. */
export interface GhostBlock {
  /** Held to references, or two live plays held to each other. */
  mode: 'judged' | 'aa'
  /** The references' folder, commit, samples a pixel and quality; none in an A/A. */
  reference: { dir: string; commit: string; samples: number; quality: string | null } | null
  paths: GhostPath[]
  stills: GhostStill[]
  numbers: Record<string, GhostNumber>
  /** Per camera, what each play past the first differs from the first's by: its pixels, and the
   *  mean and 95th percentile of its image error. */
  aa: AaCapture[]
  /** Those over every camera, the A/A floor of the measure: `null` with one play. */
  floor: AaFloor | null
  /** The captures of another world than the one held to (`poseMismatches`). */
  poses: string[]
  /** The captures left out, a picture of them that may miss an object (`wholeSegments`): with any,
   *   no threshold is set, held or lowered. */
  voids?: string[]
  thresholds: GhostThresholds | null
}

/** The thresholds of `page`'s path `path`: beside the ghost scenarios, kept in the repository
 *  (`keptFile`). */
export const thresholdsFile = (page: string, path: string) => keptFile('thresholds', page, path)

/** Each number of each play by its name — a path's `<segment>.frame…` and `<segment>.window…`, a
 *  still view's `<segment>.still…` (`ghostNumbers`) —, and across the plays their median and spread. */
function ghostNumbersOf(paths: readonly GhostPath[], stills: readonly GhostStill[]) {
  const named = new Map<string, (number | null)[]>()
  const put = (segment: string, at: number, plays: number, numbers: Record<string, number>) => {
    for (const [name, value] of Object.entries(numbers)) {
      const key = `${segment}.${name}`
      if (!named.has(key)) named.set(key, Array<number | null>(plays).fill(null))
      named.get(key)![at] = value
    }
  }
  for (const { segment, plays } of paths)
    plays.forEach(({ path, windows }, at) =>
      put(segment, at, plays.length, ghostNumbers({ path, windows })),
    )
  for (const { segment, plays } of stills)
    plays.forEach((still, at) => put(segment, at, plays.length, ghostNumbers({ still })))
  const numbers: Record<string, GhostNumber> = {}
  for (const [name, plays] of named) {
    const found = spread(plays.filter((value): value is number => value !== null))!
    numbers[name] = {
      plays,
      median: found.median,
      spread: plays.length > 1 ? found.max - found.min : null,
    }
  }
  return numbers
}

/** `report` held to the thresholds in `file`: set from it where there are none, else checked —
 *  each failure named — and lowered where `tighten` asks and it holds; a limit never rises. */
function holdThresholds(report: GhostReport, file: string, tighten: boolean): GhostThresholds {
  if (!existsSync(file)) {
    mkdirSync(dirname(file), { recursive: true })
    writeThresholds(file, baselineThresholds(report))
    return { file, set: true, tightened: false, failures: [] }
  }
  const thresholds = readThresholds(file)
  const failures = checkThresholds(report, thresholds)
  const tightened = tighten && !failures.length
  if (tightened) writeThresholds(file, tightenThresholds(thresholds, report))
  return { file, set: false, tightened, failures }
}

/** What a ghost run is: its mode, page and path (the scenario), the folder its kept frames go to,
 *  its thresholds' file (`thresholdsFile`) and whether it lowers them. */
export type GhostRun = {
  mode: 'judged' | 'aa'
  page: string
  path: string
  folder: string
  thresholds: string
  tighten: boolean
}

/** The segments of `report` a ghost run judges: those a play captured. */
export const judgedSegments = (report: { segments: readonly GhostSegment[] }) =>
  report.segments.filter(({ captures }) => captures.some((play) => play?.length))

/**
 * The ghost block of `report`'s segments: held to `references` (`judged`), its plays refused by
 * name where one did not reach the references' world (`BENCH_GHOST_POSES`); or two live plays held
 * to each other (`aa`), a play of another world named in the block. A capture that may miss an
 * object is void: left out, said in the block (`voids`). Its captures are judged on
 * `threads` threads, each said by `say` as it is judged (`judgeGhost`).
 */
export async function ghostBlock(
  report: { segments: readonly GhostSegment[] },
  run: GhostRun,
  references: ReadonlyMap<string, TruthRecord> | null,
  { threads = judgeThreads(), say = (line: string) => console.error(line) } = {},
): Promise<GhostBlock> {
  const held = run.mode === 'judged' ? references : null
  const { segments, voids } = wholeSegments(judgedSegments(report), held)
  if (held) for (const { captures } of segments) refuseOtherWorlds(captures, held)
  // Live plays drawn at two phases are refused by name before a capture is judged.
  for (const { captures } of segments) refuseOtherPhases(captures)
  const keep = { folder: run.folder, name: shotName, count: KEPT_FRAMES }
  const { paths, stills, aa } = await judgeGhost(segments, held, keep, { threads, say })
  const numbers = ghostNumbersOf(paths, stills)
  const medians = Object.fromEntries(
    Object.entries(numbers).map(([name, { median }]) => [name, median]),
  )
  const [first] = references?.values() ?? []
  return {
    mode: run.mode,
    reference: first
      ? {
          dir: dirname(first.image),
          commit: first.commit,
          samples: first.samples,
          quality: first.quality ?? null,
        }
      : null,
    paths,
    stills,
    numbers,
    aa,
    floor: aaFloorOf(aa),
    voids,
    poses: segments.flatMap(({ captures }) => poseMismatches(captures)),
    thresholds:
      held && !voids.length
        ? holdThresholds(
            { page: run.page, path: run.path, numbers: medians },
            run.thresholds,
            run.tighten,
          )
        : null,
  }
}

/** Whether the block fails its run: a threshold passed, or plays of another world. */
export const ghostFails = (block: GhostBlock | null) =>
  !!block && (block.poses.length > 0 || (block.thresholds?.failures.length ?? 0) > 0)

/** Refuses by name a run whose captures were all void (`BENCH_GHOST_VOID`): it held nothing to
 *  anything, and is no success. Its report is written first. `late`: a run that photographs that
 *  state on purpose (`BENCH_LATE_PROGRAMS`) is let through. */
export function refuseNothingJudged(
  block: Pick<GhostBlock, 'paths' | 'stills' | 'aa' | 'voids'> | null,
  late = Number(process.env.BENCH_LATE_PROGRAMS ?? 0) > 0,
) {
  const { paths = [], stills = [], aa = [], voids = [] } = block ?? {}
  if (late || !voids.length || paths.length || stills.length || aa.length) return
  throw new Error(
    `BENCH_GHOST_VOID: every capture is void, nothing was judged (${voids.length}):\n${voids.slice(0, 4).join('\n')}`,
  )
}
