/**
 * THE ONE LOAD PRIORITY SCALE of everything the engine loads: an object, a mesh made by code, an
 * imported model, a partition's streaming source. A whole number from 0 (the highest) to 255 (the
 * lowest), or one of five words that name its marks (`LOAD_PRIORITY`). It ranks within the view
 * bands (`packages/sdk-browser/src/geometry/streaming/viewBand.ts`, `loadRank`): `critical` loads
 * before every band and holds the session's first image wherever it stands; `deferred` loads after
 * every band and holds nothing; any other loads within its band, the lower first.
 */
import { clampLowWins } from '../../../math/src/scalar/reals.ts'

/** The marks of the scale, each a word: 0 the highest, 255 the lowest. */
export const LOAD_PRIORITY = {
  /** Loads before every view band and holds the session's first image wherever it stands. */
  critical: 0,
  /** Loads among the first of its view band. */
  high: 64,
  /** Loads in the middle of its view band: what a load is given when nothing is written. */
  normal: 128,
  /** Loads among the last of its view band. */
  low: 192,
  /** Loads after every view band and holds no image. */
  deferred: 255,
} as const

/** A word of the scale (`LOAD_PRIORITY`). */
export type LoadPriorityWord = keyof typeof LOAD_PRIORITY

/** A load priority: a word of the scale, or a whole number from 0 (the highest) to 255 (the
 *  lowest). */
export type LoadPriority = LoadPriorityWord | number

/** The range of the scale, both ends included; made in a call marked pure, so that a bundle that
 *  never reads it drops the scale. */
export const LOAD_PRIORITY_RANGE = /* @__PURE__ */ (() =>
  [LOAD_PRIORITY.critical, LOAD_PRIORITY.deferred] as const)()

/** What a priority takes, in words: the one refusal's text. */
export const LOAD_PRIORITY_TAKES =
  "one of 'critical', 'high', 'normal', 'low', 'deferred', or a whole number from 0 (the highest) to 255 (the lowest)"

/** The number a priority stands for on the scale: a word its mark, a number clamped to 0..255,
 *  whole; none, `normal`. */
export const priorityValue = (priority: LoadPriority = 'normal') =>
  typeof priority === 'number'
    ? clampLowWins(Math.round(priority), LOAD_PRIORITY_RANGE[0], LOAD_PRIORITY_RANGE[1])
    : LOAD_PRIORITY[priority]
