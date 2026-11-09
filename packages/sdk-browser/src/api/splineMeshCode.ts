/**
 * THE SPLINE MESHES' FAMILY (`../session/host/families.ts`, `splineMesh`): the curve, the bake and
 * the node of `object.splineMesh`, a chunk of the CDN bundle of its own that a page laying none
 * never downloads.
 */
import { SplineMesh } from '../../../sdk-core/src/world/spline/splineMesh.ts'
import type { SplineMeshOptions } from '../../../sdk-core/src/world/spline/splineTypes.ts'
import type { Mesh } from '../../../sdk-core/src/world/object/mesh.ts'

/** A spline mesh laying `source` as `options` say, once its vertices are read: a compiled model's
 *  are fetched first (`geometry.loadVertices`), any other's are at hand. */
export async function laySplineMesh(source: Mesh, options?: SplineMeshOptions) {
  await source?.geometry?.loadVertices()
  return new SplineMesh(source, options)
}
