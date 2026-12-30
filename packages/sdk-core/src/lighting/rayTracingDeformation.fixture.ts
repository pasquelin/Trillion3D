// What a tree's deformation (`rayTracingDeformation.ts`) gives a corner, read back as the trace reads it: the joints and weights of its
// vertex, and each target's displacement of it — zero for a target that lists no move of it.
import {
  DEFORMATION_MOVE_WORDS,
  DEFORMATION_VERTEX,
  deformationVertexWords,
  type RayTracingDeformation,
} from './rayTracingDeformation.ts'

/** Corner `k` of `deformation` (three a triangle, in the leaves' order). */
export function cornerOf(deformation: RayTracingDeformation, k: number) {
  const { influences, targets, verticesAt, movesAt, words } = deformation
  const floats = new Float32Array(words.buffer, words.byteOffset, words.length)
  const at =
    verticesAt + words[k] * deformationVertexWords(influences, targets) + DEFORMATION_VERTEX.corner
  const deltas = new Array<number>(3 * targets).fill(0)
  if (targets) {
    const first = words[at + 2 * influences],
      count = words[at + 2 * influences + 1]
    for (let m = first; m < first + count; m++) {
      const move = movesAt + DEFORMATION_MOVE_WORDS * m
      for (let a = 0; a < 3; a++) deltas[3 * words[move] + a] = floats[move + 1 + a]
    }
  }
  return {
    joints: [...words.subarray(at, at + influences)],
    weights: [...floats.subarray(at + influences, at + 2 * influences)],
    deltas,
  }
}

/** Every corner of `deformation`, read back (`cornerOf`). */
export const cornersOf = (deformation: RayTracingDeformation) =>
  Array.from({ length: deformation.verticesAt }, (_, k) => cornerOf(deformation, k))
