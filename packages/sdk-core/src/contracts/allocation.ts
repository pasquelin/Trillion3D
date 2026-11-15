import { WORD_RANGE } from '../../../math/src/constants.ts'
import { EngineError } from './cache.ts'

/**
 * The most bytes one store the engine makes may ever ask — a WebAssembly memory, the only store
 * that goes through `madeAt` —: the 4 GiB a 32-bit WebAssembly memory addresses. No store of the
 * engine is meant to come near it: a size past it, or one that is no whole count, is the engine's
 * own defect, never the page's memory.
 */
const STORE_CEILING_BYTES = WORD_RANGE

/** `door` asking `bytes` of memory the browser refused (`MEMORY_REFUSED`): what holds them, the
 *  bytes, and what the page can do; the browser's own error, where it threw one, in `cause`. */
export const memoryRefusal = (door: string, bytes: number, cause?: unknown) =>
  new EngineError(
    'MEMORY_REFUSED',
    `${door}: the browser refused its ${bytes} bytes; close the engine's other pages and frames, ` +
      'or reload this one',
    { door, bytes, cause },
  )

/** Whether `thrown`, by a store's constructor asked a sane size, is the browser refusing it: the
 *  `RangeError` the language throws when an allocation fails, or no error at all — a browser may
 *  throw its want of memory as a bare word. Any other error (a `TypeError` for a feature absent, a
 *  WebAssembly module's `CompileError`) is no want of memory, and goes on as it is. */
const refusal = (thrown: unknown) => thrown instanceof RangeError || !(thrown instanceof Error)

/**
 * THE ENGINE'S DOOR TO A STORE IT MAKES — a WebAssembly memory, the SDK module's or a
 * compilation's —: `door` names it, `count` × `unit` the bytes it asks. The size is checked first:
 * a count that is no whole number, a unit that is no whole positive number, or more bytes than any store may ask (`STORE_CEILING_BYTES`), is
 * the engine's own defect (`INTERNAL`, the bytes and the door). Then `make`, the store's
 * constructor on that sane size: a refusal it throws, or its promise rejects with (`refusal`), is
 * `MEMORY_REFUSED` (`memoryRefusal`). Decided here, where the size asked is known — never by
 * reading the words of an error the engine did not throw where it allocates.
 */
export function madeAt<T>(door: string, count: number, unit: number, make: () => T): T {
  const bytes = count * unit
  if (
    !Number.isSafeInteger(count) ||
    count < 0 ||
    !Number.isSafeInteger(unit) ||
    unit <= 0 ||
    bytes > STORE_CEILING_BYTES
  )
    throw new EngineError(
      'INTERNAL',
      `${door} asked ${bytes} bytes (${count} of ${unit}), which no store of the engine may ask ` +
        `(at most ${STORE_CEILING_BYTES}): a defect of the engine, to be reported`,
      { door, bytes },
    )
  const named = (thrown: unknown) => (refusal(thrown) ? memoryRefusal(door, bytes, thrown) : thrown)
  try {
    const made = make()
    return (
      made instanceof Promise
        ? made.catch((thrown: unknown) => {
            throw named(thrown)
          })
        : made
    ) as T
  } catch (thrown) {
    throw named(thrown)
  }
}
