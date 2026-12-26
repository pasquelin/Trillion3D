// The edits the refusal tests of a head and of its index make, and the refusal they await.
import { EngineError } from '../contracts/cache.ts'

export const refused = (pattern: RegExp) => (error: unknown) =>
  error instanceof EngineError && error.code === 'INVALID_CACHE' && pattern.test(error.message)

export type Edit = (view: DataView) => void
export const word =
  (at: number, value: number): Edit =>
  (view) =>
    view.setUint32(at, value, true)
export const float =
  (at: number, value: number): Edit =>
  (view) =>
    view.setFloat64(at, value, true)

/** `bytes` edited by `edit`. */
export function edited(bytes: Uint8Array, edit: Edit) {
  const copy = bytes.slice()
  edit(new DataView(copy.buffer))
  return copy
}
