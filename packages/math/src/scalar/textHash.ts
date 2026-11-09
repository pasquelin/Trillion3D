/** FNV-1a's 32-bit offset basis: the hash of no text. */
export const FNV1A_BASIS = 0x811c9dc5

/** `hash` with the code unit `unit` folded in, FNV-1a's step: a 32-bit word, signed, read
 *  unsigned by `>>> 0`. A hash of more than one lane folds its first by it (`hashOf` of a
 *  material program). */
export const fnv1aStep = (hash: number, unit: number) => Math.imul(hash ^ unit, 16777619)

/** FNV-1a of `text`'s UTF-16 code units, unsigned 32 bits: the engine's one hash of a text — the
 *  physics layouts' digest, the first lane of a material program's key, a cluster's colour seed. */
export function fnv1a(text: string) {
  let hash = FNV1A_BASIS
  for (let i = 0; i < text.length; i++) hash = fnv1aStep(hash, text.charCodeAt(i))
  return hash >>> 0
}
