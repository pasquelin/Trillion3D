import { SPARSE_IDS } from '../cut/sparseInts.ts'

/** A buffer of bytes that is resized in place, up to a byte for every key a catalogue holds. */
type ResizableBuffer = ArrayBuffer & { resize(bytes: number): void }
const ResizableBuffer = ArrayBuffer as unknown as new (
  bytes: number,
  options: { maxByteLength: number },
) => ResizableBuffer

/**
 * The holders of each page key of the root cover, one byte a key (`coverHolders.ts`), in a table
 * that grows with the catalogue and keeps its identity: every reader holds this one array, and a
 * key a source added to the session brings (`fitCoverKeys`) reads and counts in it at once, the
 * keys it held untouched. Its length follows its buffer's.
 */
export function createCoverKeys(count: number): Uint8Array {
  return new Uint8Array(new ResizableBuffer(count, { maxByteLength: SPARSE_IDS }))
}

/** `keys` holds `count` keys: the new ones held by none, those past `count` — given back by a
 *  compaction of the catalogue, held by none (`../../placement/ranks/compactKeys.ts`) — dropped. */
export function fitCoverKeys(keys: Uint8Array, count: number) {
  if (count !== keys.length) (keys.buffer as ResizableBuffer).resize(count)
}
