// A page the CPU raster's tests draw: triangles of their own positions, each three a triangle, or
// a line's quads by their own indices.
import * as G from '../../../../packages/sdk-browser/src/scene/host/graph/graph.fixture.ts'
import { Geometry } from '../../../../packages/sdk-core/src/world/geometry/geometry.ts'
import type { VisPage } from '../../../../packages/sdk-browser/src/visibility/types.ts'
import type { Side } from '../../../../packages/sdk-core/src/contracts/material.ts'
import { surfaceOf } from '../../../../packages/sdk-browser/src/geometry/pages/surface.ts'

/** What a page holds beside its points: its own indices (each point once, in order, by default),
 *  normals (three numbers a point), UVs (two a point) and surface settings. */
interface PageParts {
  array?: Uint32Array
  normal?: readonly number[]
  uv?: readonly number[]
  surface?: Parameters<typeof G.basicSurface>[0]
}

/** The triangles of `positions` (x, y, z a point, three points a triangle, in their order unless
 *  `array` says) under a basic surface of `side`. */
export function visPage(
  positions: readonly number[],
  side: Side,
  { array, normal, uv, surface }: PageParts = {},
): VisPage {
  const geometry = new Geometry()
  geometry.setAttribute('position', G.floatAttribute(positions, 3))
  if (normal) geometry.setAttribute('normal', G.floatAttribute(normal, 3))
  if (uv) geometry.setAttribute('uv', G.floatAttribute(uv, 2))
  return {
    array: array ?? Uint32Array.from({ length: positions.length / 3 }, (_, at) => at),
    attributes: geometry.attributes,
    material: surfaceOf(G.basicSurface({ ...surface, side })),
  }
}
