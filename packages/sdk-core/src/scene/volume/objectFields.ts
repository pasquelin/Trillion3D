import { hypot3 } from '../../../../math/src/float/hypot.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'
import type { numberSetting } from '../../contracts/settingRules.ts'
import { EngineError } from '../../contracts/cache.ts'
import type { EngineErrorCode } from '../../contracts/errorCodes.ts'

/** What the objects of the volume (a fog volume, a density volume, a fog sphere) share
 *  of their declaration: the identity placement, the refusal that names the object, the check of
 *  its placement and the comparison of two resolved ones. */

/** The placement an object names none of: the identity, as the plain numbers a declaration gives. */
export const IDENTITY_MATRIX: readonly number[] = Array.from(IDENTITY_MATRIX4)

/** A refusal of one object of the volume, by its id. */
export type VolumeRefusal = (id: unknown, message: string) => never

/** The refusal of the objects `noun` names: `code`, and `noun id: message`. */
export const volumeRefusal =
  (code: EngineErrorCode, noun: string): VolumeRefusal =>
  (id, message) => {
    throw new EngineError(code, `${noun} ${String(id)}: ${message}`, { id })
  }

/** The length of the column of `matrix` that begins at `at`: 0, 4 or 8 for an axis. */
export const columnLength = (matrix: readonly number[], at: number) =>
  hypot3(matrix[at], matrix[at + 1], matrix[at + 2])

/** A finite number, else refused by `name`. */
export function finiteNumber(
  refuse: VolumeRefusal,
  id: string,
  name: string,
  value: unknown,
): number {
  if (typeof value !== 'number' || !Number.isFinite(value))
    refuse(id, `${name} expects a finite number`)
  return value
}

/** `value` held to the range of `rule`, its default where it names none; else refused by the rule's field, as `finiteNumber` does. */
export const heldNumber = (
  refuse: VolumeRefusal,
  id: string,
  { field, default: fallback, range }: ReturnType<typeof numberSetting>,
  value: unknown,
) => clamp(finiteNumber(refuse, id, field, value === undefined ? fallback : value), ...range)

/** Refuses a `matrix` that is not sixteen finite numbers, in a list or a typed array. */
export function checkMatrix(refuse: VolumeRefusal, id: string, matrix: readonly number[]) {
  const list = Array.isArray(matrix) || ArrayBuffer.isView(matrix)
  if (!list || matrix.length !== 16 || !Array.prototype.every.call(matrix, Number.isFinite))
    refuse(id, 'matrix expects sixteen finite numbers')
}

/** Refuses an `id` that is no non-empty string, and a `matrix` that is no placement: not sixteen finite numbers, or a column of no length. */
export function checkPlaced(refuse: VolumeRefusal, id: string, matrix: readonly number[]) {
  if (typeof id !== 'string' || !id) refuse(id, 'id expects a non-empty string')
  checkMatrix(refuse, id, matrix)
  if ([0, 4, 8].some((at) => columnLength(matrix, at) <= 0))
    refuse(id, 'matrix expects columns that are not of length 0')
}

/** Whether two resolved objects are the same: their numbers, and the very graph at the version it
 *  was read (the graph is no text a comparison can read). */
export const sameGraphedObject = <T extends { graph?: unknown }>(a: T, b: T) =>
  a.graph === b.graph &&
  JSON.stringify({ ...a, graph: undefined }) === JSON.stringify({ ...b, graph: undefined })
