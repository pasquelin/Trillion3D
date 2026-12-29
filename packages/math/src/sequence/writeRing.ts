/** What a write that names no one number leaves, and what one too old to be kept reads as: a reader reads everything again. */
export const ANY_WRITTEN = -1

/**
 * THE NUMBERS LAST WRITTEN, for any number of readers: each write moves `revision` and leaves its number, the last `kept` of them (a power
 * of two) read back by the revision they were written at. A reader keeps the revision it last read and reads from
 * there, which takes nothing from another reader; one further behind than `kept` reads `ANY_WRITTEN`. Only numbers are kept.
 */
export function createWriteRing(kept: number) {
  const writes = new Int32Array(kept)
  let revision = 0
  return {
    /** The number a write moves: the same at two reads, nothing was written between. */
    revision: () => revision,
    write(number = ANY_WRITTEN) {
      writes[revision++ & (kept - 1)] = number
    },
    /** What write number `write` named: the writes since a reader's last read are those from the revision it read to the
     *  one it reads now, less one. */
    at: (write: number) => (revision - write > kept ? ANY_WRITTEN : writes[write & (kept - 1)]),
  }
}

export type WriteRing = ReturnType<typeof createWriteRing>
