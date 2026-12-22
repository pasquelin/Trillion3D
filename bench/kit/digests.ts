// The digests the page asks (`crypto.subtle.digest`): the engine names a geometry it cuts by the
// SHA-256 of its bytes before the object joins its scene (`session/world/cutContent.ts`). The
// platform computes one on a thread of its own, in its own time, so an object joined a frame sooner
// or later as the machine went. Each is counted as a file read is (`fileFetch.ts`): a frame begins
// once the digests the frames before it asked have landed (`answers.ts`).
import { countedRead } from './fileFetch.ts'

/** A digest under way, as a refusal names it. */
const DIGEST = 'a digest of the page'

/** The digests that count already. */
const counted = new WeakSet<SubtleCrypto['digest']>()

/** Counts the digests asked of `subtle` from now, this thread's own by default, once. */
export function countDigests(subtle: SubtleCrypto = crypto.subtle) {
  const digest = subtle.digest
  if (counted.has(digest)) return
  const counting: SubtleCrypto['digest'] = (algorithm, data) =>
    countedRead(DIGEST, () => digest.call(subtle, algorithm, data))
  counted.add(counting)
  Object.defineProperty(subtle, 'digest', { value: counting, configurable: true, writable: true })
}
