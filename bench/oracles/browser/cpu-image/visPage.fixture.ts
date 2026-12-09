// A page the CPU raster's tests draw: triangles of their own positions, each three a triangle.
import * as G from '../../../../packages/sdk-browser/src/scene/host/graph/graph.fixture.ts'
import { Geometry } from '../../../../packages/sdk-core/src/world/geometry/geometry.ts'
import type { VisPage } from '../../../../packages/sdk-browser/src/visibility/types.ts'
import type { Side } from '../../../../packages/sdk-core/src/contracts/material.ts'
import { surfaceOf } from '../../../../packages/sdk-browser/src/geometry/pages/surface.ts'

/** The triangles of `positions` (x, y, z a point, three points a triangle, in their order) under a
 *  basic surface of `side`. */
export function visPage(positions: readonly number[], side: Side): VisPage {
  const geometry = new Geometry()
  geometry.setAttribute('position', G.floatAttribute(positions, 3))
  return {
    array: Uint32Array.from({ length: positions.length / 3 }, (_, at) => at),
    attributes: geometry.attributes,
    material: surfaceOf(G.basicSurface({ side })),
  }
}
