/** FNV-1a's 32-bit offset basis: the hash of no text.
 *  @internal Read by textHash.test.ts. */
export const FNV1A_BASIS = 0x811c9dc5

/** `hash` with the code unit `unit` folded in, FNV-1a's step: a 32-bit word, signed, read
 *  unsigned by `>>> 0`. A hash of more than one lane folds its first by it (`textWord`), and the
 *  glTF export its key times' bits (`modules/gltfExport/animations.ts`). */
export const fnv1aStep = (hash: number, unit: number) => Math.imul(hash ^ unit, 16777619)

/** FNV-1a of `text`'s UTF-16 code units, unsigned 32 bits: the engine's one hash of a text — the
 *  physics layouts' digest, the first lane of a material program's key, a cluster's colour seed. */
export function fnv1a(text: string) {
  let hash = FNV1A_BASIS
  for (let i = 0; i < text.length; i++) hash = fnv1aStep(hash, text.charCodeAt(i))
  return hash >>> 0
}

/** A word naming `text`, sixty-four bits, where 32 would let two texts meet: two sums of its
 *  characters that mix them differently — FNV-1a (`fnv1aStep`) and a second lane —, in base 36,
 *  seven digits each. What names a material program (`compileGraph`) and what a device's key names
 *  a pipeline's shader and layouts by (`pipelineCache.ts`), which compares their texts where a key
 *  is found: two texts may share a word (`pipelineCache.test.ts` holds two). */
export function textWord(text: string) {
  let a = FNV1A_BASIS,
    b = 0x9747b28c
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    a = fnv1aStep(a, c)
    b = Math.imul(b ^ c, 0x5bd1e995)
    b ^= b >>> 13
  }
  const word = (h: number) => (h >>> 0).toString(36).padStart(7, '0')
  return `${word(a)}${word(b)}`
}
