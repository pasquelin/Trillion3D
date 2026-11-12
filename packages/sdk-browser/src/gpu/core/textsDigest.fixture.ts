// The digest the pins of program texts compare (`../../visibility/programIdentity.test.ts` and its
// kin): a byte moved in any text, or texts in another order, give another.
import { createHash } from 'node:crypto'

/** The sha256 of `texts`, in hex, each text closed by a zero byte. */
export function textsDigest(texts: readonly string[]) {
  const hash = createHash('sha256')
  for (const text of texts) hash.update(text).update('\0')
  return hash.digest('hex')
}
