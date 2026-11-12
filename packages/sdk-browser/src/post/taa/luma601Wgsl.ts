import { wgslFn } from '../../../../math/src/wgsl/decl.ts'

/** The Rec. 601 luma the spatial anti-aliaser measures in, both its browse and whether aliasing
 *  is visible at all, and the reprojection reads. */
export const LUMA_601_WGSL = wgslFn(
  'luma601',
  [],
  'fn luma601(c:vec3f)->f32{return dot(c,vec3f(0.299,0.587,0.114));}',
)
