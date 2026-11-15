// A ghost run's segments judged (#1598): each moving segment's captures held, frame by frame, to
// the reference of the same instant (`../ghost/judge.ts`), the disocclusion window opened at each
// window's first frame read over the eight after it (`../ghost/windows.ts`), the worst frames of
// the first play kept as pictures (`../ghost/keep.ts`); each still view's frames held to one
// another (`../ghost/flicker.ts`); and, with two plays or more, what they differ by — pixels, and
// the image error of each play's capture held to the first's (the A/A floor). Every capture is
// judged once, on the judge's threads (`../ghost/judgePool.ts`): each picture decoded and read once,
// a reference once for every play, a mask once; each capture said as it is judged.
import { maxOf } from '../../../packages/math/src/sequence/lists.ts'
import { judgePath, type JudgedFrame, type PathError } from '../ghost/judge.ts'
import type { CaptureJob, CaptureResult, DepthRecord } from '../ghost/judgeJob.ts'
import { judgeInOrder } from '../ghost/judgePool.ts'
import { DisocclusionWindows, type WindowErrors } from '../ghost/windows.ts'
import { FlickerCounts, type FlickerShares } from '../ghost/flicker.ts'
import { keepWorst, WorstMaps } from '../ghost/keep.ts'
import type { Capture } from '../truth/judge.ts'
import type { TruthRecord } from '../truth/record.ts'

/** A merged segment as the ghost judge reads it: its name, whether it is a still view, and each
 *  play's captures. */
export type GhostSegment = {
  name: string
  stand?: boolean
  captures: readonly (readonly Capture[] | undefined)[]
}

/** A moving segment held to its references: per play, the per-frame numbers, the path's spread over
 *  them and its windows; the first play's worst frames kept. */
export interface GhostPath {
  segment: string
  plays: { frames: JudgedFrame[]; path: PathError; windows: WindowErrors }[]
  kept: string[]
}

/** A still view's flicker, per play. */
export interface GhostStill {
  segment: string
  plays: FlickerShares[]
}

/** Each play's captures of `segment`, in frame order: every play captured the same frames. */
function framesOf(segment: GhostSegment) {
  const plays = segment.captures.map((play) =>
    [...(play ?? [])].sort((a, b) => (a.frame ?? 0) - (b.frame ?? 0)),
  )
  const shots = plays[0]?.map(({ shot }) => shot) ?? []
  plays.forEach((play, at) => {
    if (play.length !== shots.length || play.some(({ shot }, k) => shot !== shots[k]))
      throw new Error(
        `BENCH_GHOST_UNJUDGED: play ${at + 1} captured ${play.length} frames of ${segment.name}, play 1 ${shots.length}, not the same`,
      )
  })
  return plays
}

/** The reference of `shot`, refused by name when the run read none. */
function referenceOf(references: ReadonlyMap<string, TruthRecord>, shot: string) {
  const record = references.get(shot)
  if (!record) throw new Error(`BENCH_TRUTH_MISSING: no reference of ${shot} was read`)
  return record
}

/** A reference's depth, where its record keeps one (a window's first frame, the frame before it). */
const depthOf = (record: TruthRecord | undefined): DepthRecord | null =>
  record?.depth && record.camera ? { depth: record.depth, camera: record.camera } : null

/** What one capture of the plays past the first differs from the first play's by, each play's in
 *  turn: its pixels that differ, and the image error of its picture held to the first's
 *  (`judgeShot`) — the mean and the 95th percentile of its pixels. */
export interface AaCapture {
  shot: string
  differing: number[]
  mean: number[]
  p95: number[]
}

/** How a judged capture is read back: its segment's, and its frame. */
type Reader = (result: CaptureResult, frame: number) => void

/**
 * The capture jobs of `segment` (`CaptureJob`) and the reader of their results: a moving segment
 * held to `references` (`judged`) — per play its frames, its windows, the first play's worst frames
 * kept under `keep` — or a still view's flicker; with two plays or more, the A/A floor (`aa`).
 * `finish` gives the segment's path or still, once its last capture is read.
 */
function segmentJudge(
  segment: GhostSegment,
  references: ReadonlyMap<string, TruthRecord> | null,
  keep: { folder: string; name: string; count: number },
  aa: AaCapture[],
) {
  const plays = framesOf(segment)
  // A still view is held to itself, never to a reference.
  const held = segment.stand ? null : references
  const judged = held !== null
  const windows = plays.map(() => new DisocclusionWindows())
  const frames: JudgedFrame[][] = plays.map(() => [])
  const flicker = plays.map(() => new FlickerCounts())
  const worst = new WorstMaps(keep.count)
  let before: { frame: number; record: TruthRecord } | null = null
  // A capture's frame, its place in the segment where a run file older than frames names none.
  const frameAt = (at: number) => plays[0][at].frame ?? at
  const jobs = (plays[0] ?? []).map(({ shot }, at): CaptureJob => {
    const frame = frameAt(at)
    const lives = plays.map((play) => play[at].path)
    if (!held) return { shot, lives, pictures: !!segment.stand }
    const record = referenceOf(held, shot)
    const now = depthOf(record),
      then = depthOf(before?.frame === frame - 1 ? before.record : undefined)
    before = { frame, record }
    return {
      shot,
      lives,
      reference: { image: record.image, ...(now && then && { depths: { now, before: then } }) },
    }
  })
  const read: Reader = (result, frame) => {
    if (judged)
      result.judged.forEach(({ map, ...error }, p) => {
        windows[p].add(frame, map, result.mask)
        if (p === 0) worst.offer(frame, { ...error, map }, result.mask, result.kept ?? undefined)
        frames[p].push({ frame, error })
      })
    if (segment.stand) result.pictures!.forEach((picture, p) => flicker[p].add(picture))
    if (plays.length > 1)
      aa.push({
        shot: result.shot,
        differing: result.aa.map(({ differing }) => differing),
        mean: result.aa.map(({ mean }) => mean),
        p95: result.aa.map(({ p95 }) => p95),
      })
  }
  const finish = (): GhostPath | GhostStill | null => {
    if (segment.stand)
      return { segment: segment.name, plays: flicker.map((counts) => counts.result()) }
    if (!judged) return null
    const kept = keepWorst(
      keep.folder,
      keep.name,
      worst.held().map(({ frame, map, mask, pictures }) => ({ frame, ...pictures!, map, mask })),
      keep.count,
    )
    return {
      segment: segment.name,
      plays: frames.map((judgedFrames, p) => ({
        frames: judgedFrames,
        path: judgePath(judgedFrames),
        windows: windows[p].result(),
      })),
      kept,
    }
  }
  return { jobs, frames: jobs.map((_, at) => frameAt(at)), read, finish }
}

/** What the judge says of a capture as it is judged: its place, each play's mean against the
 *  reference, each play past the first's against the first's, the seconds since the judge began. */
function judgedLine(result: CaptureResult, at: number, total: number, started: number) {
  const means = (values: number[]) => values.map((value) => value.toFixed(4)).join(' ')
  return [
    `[bench] ghost judged ${result.shot}, ${at + 1} of ${total}`,
    ...(result.judged.length ? [`plays ${means(result.judged.map(({ mean }) => mean))}`] : []),
    ...(result.aa.length ? [`A/A ${means(result.aa.map(({ mean }) => mean))}`] : []),
    `${((performance.now() - started) / 1000).toFixed(1)} s`,
  ].join(', ')
}

/**
 * `segments` judged: the moving ones held to `references` where given (`GhostPath`), the still
 * views to themselves (`GhostStill`), and the A/A floor of each capture with two plays or more —
 * every capture on `threads` threads, said by `say` as it is judged, in the captures' order.
 */
export async function judgeGhost(
  segments: readonly GhostSegment[],
  references: ReadonlyMap<string, TruthRecord> | null,
  keep: { folder: string; name: (segment: string) => string; count: number },
  { threads, say }: { threads: number; say: (line: string) => void },
) {
  const aa: AaCapture[] = []
  const judges = segments.map((segment) =>
    segmentJudge(segment, references, { ...keep, name: keep.name(segment.name) }, aa),
  )
  const order = judges.flatMap((judge) => judge.jobs.map((job, k) => ({ judge, job, k })))
  const started = performance.now()
  await judgeInOrder(
    order.map(({ job }) => job),
    threads,
    (result, at) => {
      const { judge, k } = order[at]
      judge.read(result, judge.frames[k])
      say(judgedLine(result, at, order.length, started))
    },
  )
  const found = judges.map((judge) => judge.finish())
  return {
    paths: found.filter((one): one is GhostPath => !!one && 'kept' in one),
    stills: found.filter((one): one is GhostStill => !!one && !('kept' in one)),
    aa,
    captures: order.length,
  }
}

/** The floor of a measure, one number of the plays' captures held to the first (`AaCapture`): its
 *  mean over them, its largest, and the capture and play it is at. */
export interface AaNumber {
  mean: number
  worst: number
  shot: string
  play: number
}

/** The floor of the measure over every capture: the captures held (each play past the first's), how
 *  many differ, the most pixels one differs by, and the image error's mean and 95th percentile —
 *  each its mean over the captures and its largest, named. `null` with one play. */
export interface AaFloor {
  captures: number
  differing: number
  pixels: number
  mean: AaNumber
  p95: AaNumber
}

/** One number of every capture of `aa` (`pick`), spread: its mean, and its largest — the first
 *  of equals — at its capture and play (counted from 1, the first play the one held to). */
function aaNumber(aa: readonly AaCapture[], pick: (capture: AaCapture) => number[]): AaNumber {
  let total = 0,
    count = 0
  const found: AaNumber = { mean: 0, worst: -Infinity, shot: '', play: 0 }
  for (const capture of aa)
    pick(capture).forEach((value, k) => {
      total += value
      count++
      if (value <= found.worst) return
      Object.assign(found, { worst: value, shot: capture.shot, play: k + 2 })
    })
  found.mean = total / count
  return found
}

/** The floor of the measure over the captures of `aa`: `null` where no play was held to another. */
export function aaFloorOf(aa: readonly AaCapture[]): AaFloor | null {
  const differing = aa.flatMap((capture) => capture.differing)
  if (!differing.length) return null
  return {
    captures: differing.length,
    differing: differing.filter((pixels) => pixels > 0).length,
    pixels: maxOf(differing),
    mean: aaNumber(aa, (capture) => capture.mean),
    p95: aaNumber(aa, (capture) => capture.p95),
  }
}
