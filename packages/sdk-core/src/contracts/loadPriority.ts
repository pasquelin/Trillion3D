/**
 * THE ONE LOAD PRIORITY SCALE of everything the engine loads: an object, a mesh made by code, an
 * imported model, a partition's streaming source. A whole number from 0 (the highest) to 255 (the
 * lowest), or one of five words that name its marks (`LOAD_PRIORITY`). It ranks within the view
 * bands (`packages/sdk-browser/src/geometry/streaming/viewBand.ts`, `loadRank`): `critical` loads
 * before every band and holds the session's first image wherever it stands; `deferred` loads after
 * every band and holds nothing; any other loads within its band, the lower first.
 */

/** The marks of the scale, each a word: 0 the highest, 255 the lowest. */
export const LOAD_PRIORITY = {
  critical: 0,
  high: 64,
  normal: 128,
  low: 192,
  deferred: 255,
} as const

/** A word of the scale (`LOAD_PRIORITY`). */
export type LoadPriorityWord = keyof typeof LOAD_PRIORITY

/** A load priority: a word of the scale, or a whole number from 0 (the highest) to 255 (the
 *  lowest). */
export type LoadPriority = LoadPriorityWord | number

/** The range of the scale, both ends included. */
export const LOAD_PRIORITY_RANGE = [LOAD_PRIORITY.critical, LOAD_PRIORITY.deferred] as const

/** What a priority takes, in words: the one refusal's text. */
export const LOAD_PRIORITY_TAKES =
  "one of 'critical', 'high', 'normal', 'low', 'deferred', or a whole number from 0 (the highest) to 255 (the lowest)"

/** Whether `value` is a word of the scale. */
export const isLoadPriorityWord = (value: unknown): value is LoadPriorityWord =>
  typeof value === 'string' && Object.hasOwn(LOAD_PRIORITY, value)

/** Whether `value` is a priority the scale takes: a word of it, or a whole number in its range. */
export const isLoadPriority = (value: unknown): value is LoadPriority =>
  isLoadPriorityWord(value) ||
  (Number.isInteger(value) &&
    (value as number) >= LOAD_PRIORITY_RANGE[0] &&
    (value as number) <= LOAD_PRIORITY_RANGE[1])

/** The number a priority stands for on the scale: a word its mark, a number clamped to 0..255,
 *  whole; none, `normal`. */
export const priorityValue = (priority: LoadPriority = 'normal') =>
  typeof priority === 'number'
    ? Math.max(LOAD_PRIORITY_RANGE[0], Math.min(LOAD_PRIORITY_RANGE[1], Math.round(priority)))
    : LOAD_PRIORITY[priority]
