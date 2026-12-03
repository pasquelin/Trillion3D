import type { VisMaterial } from './materialType.ts'

/** The second normal factor of `mat` in the frame a pass shades in: one read from vertex
 *  tangents takes the factor written for them, one rebuilt from the triangle — every page's —
 *  the factor turned for it (`../geometry/pages/surfaceRecord.ts`). */
export const frameNormalScaleY = (mat: VisMaterial, vertexTangents: boolean) =>
  vertexTangents ? (mat.tangentNormalScaleY ?? mat.normalScaleY) : mat.normalScaleY

/** The clear coat's normal map's second factor of `mat` in the frame a pass shades in, by the base
 *  map's rule (`frameNormalScaleY`). */
export function frameCoatNormalScaleY(mat: VisMaterial, vertexTangents: boolean) {
  const rebuilt = mat.clearcoatNormalScale?.[1] ?? 1
  return vertexTangents ? (mat.clearcoatTangentNormalScaleY ?? rebuilt) : rebuilt
}
