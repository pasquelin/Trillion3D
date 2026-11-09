import { object as placed } from '../../../sdk-core/src/world/object/index.ts'
import type { Mesh } from '../../../sdk-core/src/world/object/mesh.ts'
import type { SplineMesh as SplineMeshNode } from '../../../sdk-core/src/world/spline/splineMesh.ts'
import type { SplineMeshOptions } from '../../../sdk-core/src/world/spline/splineTypes.ts'
import { families } from '../session/host/families.ts'

/** A mesh laid along a curve (`object.splineMesh`), the node its family makes: a type alone for the
 *  page, its code fetched with the family, never held by the CDN core. */
export type SplineMesh = SplineMeshNode
export type {
  SplineAxis,
  SplineGround,
  SplineMeshOptions,
  SplinePoint,
} from '../../../sdk-core/src/world/spline/splineTypes.ts'

/** What the page's `object` family adds to the core's: the meshes laid along a curve, whose code is
 *  fetched by the first of them (`splineMesh`). */
export interface SplineCalls {
  /**
   * A mesh laid along a curve, Unreal's landscape spline meshes: copies of `source` bent along each
   * segment between two control points — a road, a bank, a fence —, widened, banked and stretched
   * as the points say, each segment a mesh drawn and met by rays as any, and a static body of its
   * triangles. Baked on the CPU: a still spline costs nothing a frame; an edit bakes again only the
   * segments it changes.
   * @param source - The mesh laid, wearing a page's material: its geometry bent, its material and
   *   fields worn by every segment; a compiled model's geometry is laid as `object.mesh(geometry,
   *   material)`, its vertices fetched first.
   * @param options - The points, and the settings of `SplineMesh` not left at their defaults.
   * @returns The spline mesh, a node to add to the scene.
   * @example const road = await object.splineMesh(tile, { points: [{ position: [0, 0, 0], width: 8 }, { position: [40, 2, 10], width: 8 }] }); world.scene.add(road)
   */
  splineMesh(source: Mesh, options?: SplineMeshOptions): Promise<SplineMesh>
}

/** The `object` family of the page: the core's, and the meshes laid along a curve. */
export const object: typeof placed & SplineCalls = {
  ...placed,
  splineMesh: async (source, options) =>
    (await families.splineMesh.load()).laySplineMesh(source, options),
}
