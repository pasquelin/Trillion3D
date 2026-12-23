import { wgslBlock } from '../../../math/src/wgsl/decl.ts'
import { length3 } from '../../../math/src/vector/vector.ts'

/**
 * THE ROW THAT GIVES A POINT'S DEPTH ALONG THE VIEW, in metres, by its dot with the point: of a perspective's
 * view-projection its last row, the clip w; of an orthographic one, whose clip w is 1 everywhere, the distance from the
 * near plane, that its reversed depth falls with. Written at `at` of `out` from the column-major `matrix`.
 */
export function writeDepthRow(out: Float32Array, at: number, matrix: Float64Array) {
  const flat = !matrix[3] && !matrix[7] && !matrix[11]
  if (flat) {
    const scale = 1 / length3(matrix[2]!, matrix[6]!, matrix[10]!)
    for (let i = 0; i < 3; i++) out[at + i] = -matrix[i * 4 + 2]! * scale
    out[at + 3] = (1 - matrix[14]!) * scale
  } else for (let i = 0; i < 4; i++) out[at + i] = matrix[i * 4 + 3]!
}

/** The same row in a program, of the view-projection `m`. */
export const DEPTH_ROW_WGSL = wgslBlock(
  'DEPTH_ROW_WGSL',
  [],
  `fn depthRow(m:mat4x4f)->vec4f{
 let w=vec4f(m[0].w,m[1].w,m[2].w,m[3].w);
 let away=vec3f(m[0].z,m[1].z,m[2].z);
 return select(w,vec4f(-away,1.0-m[3].z)/max(length(away),1e-30),all(w.xyz==vec3f(0.0)));
}`,
)
