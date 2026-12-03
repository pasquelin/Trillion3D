// The cell hash the noises' shaders call, for a test's runner of their text (`shaderRun`).

/** The cell hash the shaders call (`rand3dPcg16`), in 32-bit words: the runner's arithmetic is a
 *  double's, whose sums a hash's words outgrow. */
export function rand3dPcg16(p: readonly number[]) {
  const v = p.map((c) => (Math.imul(c >>> 0, 1664525) + 1013904223) >>> 0)
  for (let round = 0; round < 2; round++)
    for (let k = 0; k < 3; k++) v[k] = (v[k]! + Math.imul(v[(k + 1) % 3]!, v[(k + 2) % 3]!)) >>> 0
  return v.map((word) => word >>> 16)
}
