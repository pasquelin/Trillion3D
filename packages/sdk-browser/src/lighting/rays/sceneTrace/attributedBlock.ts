import type { GeometryBlock } from '../../../geometry/rows/page/pageRowMaterial.ts'

/** The geometry a triangle with corner attributes has, as the resolve's rows say it: a texture coordinate and a normal, no stored tangent, the vertex colour where the surface reads it. */
export const attributed = (colours: boolean): GeometryBlock => ({
  vertexBase: 0,
  count: 0,
  hasUv: true,
  hasNormal: true,
  hasTangent: false,
  hasColor: colours,
})
