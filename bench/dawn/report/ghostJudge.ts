// A ghost run's segments judged (#1598): each moving segment's captures held, frame by frame, to
// the reference of the same instant (`../ghost/judge.ts`), the disocclusion window opened at each
// window's first frame read over the eight after it (`../ghost/windows.ts`), the worst frames of
// the first play kept as pictures (`../ghost/keep.ts`); each still view's frames held to one
// another (`../ghost/flicker.ts`); and, with two plays or more, what they differ by pixel for
// pixel (the A/A floor). One frame decoded at a time: a path holds no map a frame.
import { readFileSync } from 'node:fs'
import { decodePng } from '../../../packages/sdk-node/src/image/png.mts'
import { compareImages } from '../../../packages/sdk-core/src/diagnostic/compareImages.ts'
import {
  judgePath,
  judgeShot,
  type JudgedFrame,
  type PathError,
  type Picture,
} from '../ghost/judge.ts'
import { disocclusionMask } from '../ghost/disocclusion.ts'
import { DisocclusionWindows, type WindowErrors } from '../ghost/windows.ts'
import { stillFlicker, type FlickerShares } from '../ghost/flicker.ts'
import { keepWorst, WorstMaps } from '../ghost/keep.ts'
import { readDepthView } from '../truth/depthView.ts'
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

const picture = (path: string): Picture => decodePng(readFileSync(path))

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

/** The disocclusion mask of frame `frame` against the frame before it, both references keeping
 *  their depth (a window's first frame); `null` elsewhere. */
function maskOf(now: TruthRecord, before: TruthRecord | undefined, size: Picture) {
  if (!now.depth || !now.camera || !before?.depth || !before.camera) return null
  const { width, height } = size
  return disocclusionMask(
    readDepthView(now.depth, now.camera, width, height),
    readDepthView(before.depth, before.camera, width, height),
  )
}

/**
 * `segment`'s captures held to `references`, frame by frame, every play at once so each reference
 * is decoded once: per play the per-frame numbers, the path's spread and its windows, a window
 * opened where a frame's reference and the one before keep their depth. The `count` worst frames
 * of the first play are kept under `folder`, its live picture, the reference, the error map and the
 * mask (`keepWorst`).
 */
export function judgeGhostPath(
  segment: GhostSegment,
  references: ReadonlyMap<string, TruthRecord>,
  keep: { folder: string; name: string; count: number },
): GhostPath {
  const plays = framesOf(segment)
  const windows = plays.map(() => new DisocclusionWindows())
  const judged: JudgedFrame[][] = plays.map(() => [])
  const worst = new WorstMaps(keep.count)
  let before: { frame: number; record: TruthRecord } | null = null
  for (const [at, { shot, frame = at }] of (plays[0] ?? []).entries()) {
    const record = referenceOf(references, shot)
    const reference = picture(record.image)
    const previous = before?.frame === frame - 1 ? before.record : undefined
    const mask = maskOf(record, previous, reference)
    plays.forEach((play, p) => {
      const { map, ...error } = judgeShot(picture(play[at].path), reference, { mask })
      windows[p].add(frame, map, mask)
      if (p === 0) worst.offer(frame, { ...error, map }, mask)
      judged[p].push({ frame, error })
    })
    before = { frame, record }
  }
  const kept = keepWorst(
    keep.folder,
    keep.name,
    worst.held().map(({ frame, map, mask }) => {
      const capture = plays[0].find((each) => each.frame === frame)!
      const reference = picture(referenceOf(references, capture.shot).image)
      return { frame, live: picture(capture.path), reference, map, mask }
    }),
    keep.count,
  )
  return {
    segment: segment.name,
    plays: judged.map((frames, p) => ({
      frames,
      path: judgePath(frames),
      windows: windows[p].result(),
    })),
    kept,
  }
}

/** A still view's flicker in each play: its frames decoded one at a time, in order. */
export function judgeStill(segment: GhostSegment): GhostStill {
  return {
    segment: segment.name,
    plays: framesOf(segment).map((play) =>
      stillFlicker(
        (function* () {
          for (const { path } of play) yield picture(path)
        })(),
      ),
    ),
  }
}

/** What two plays of one path differ by, a capture at a time: per camera, the pixels each play past
 *  the first differs from the first by (0 expected: the floor any other difference stands on). */
export function aaFloor(segment: GhostSegment) {
  const plays = framesOf(segment)
  if (plays.length < 2) return []
  return plays[0].map(({ shot, path }, at) => {
    const first = picture(path).rgba
    return {
      shot,
      differing: plays
        .slice(1)
        .map((play) => compareImages(first, picture(play[at].path).rgba, { alpha: false }))
        .map(({ differentPixels }) => differentPixels),
    }
  })
}
