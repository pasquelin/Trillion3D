import {
  surfaceOf,
  type PageSurface,
} from '../../packages/sdk-browser/src/geometry/pages/surface.ts'
import * as G from '../../packages/sdk-browser/src/scene/host/graph/graph.fixture.ts'
import { Matrix4 } from '../../packages/sdk-core/src/world/math/matrix4.ts'
import { Geometry } from '../../packages/sdk-core/src/world/geometry/geometry.ts'
import type { Camera } from '../../packages/sdk-core/src/world/camera/camera.ts'
import type { VisPage } from '../../packages/sdk-browser/src/visibility/types.ts'
import { engineCamera } from '../../packages/sdk-browser/src/camera/camera.fixture.ts'
import type { EngineCamera } from '../../packages/sdk-browser/src/camera/engineCamera.ts'
import { identityLocations } from '../../packages/sdk-browser/src/geometry/selection/placements.fixture.ts'
import type { HizPage } from '../../packages/sdk-browser/src/visibility/hiz/types.ts'
import type { HizBounds } from '../../bench/oracles/browser/hizRejects.ts'
import { buildHizPyramid } from '../../bench/oracles/browser/hizPyramid.ts'
import { visibilityDepth } from '../../packages/sdk-browser/src/visibility/hiz/visibilityDepth.fixture.ts'
import { HIZ_BOUNDS_VALUES } from '../../packages/sdk-browser/src/visibility/hiz/corners.ts'
import { projectBoxesFlat } from '../../packages/sdk-browser/src/visibility/hiz/projection.fixture.ts'
import { rasterVisibilityIds } from '../../bench/oracles/browser/cpu-image/raster.ts'
import { boxCenter } from '../../packages/math/src/geometry/box.ts'

/** A square view of `fov` degrees from (0, 0, `z`) toward the origin, its near plane at `near`. */
export function cameraAt(z = 5, near = 0.1, fov = 55) {
  return G.aimed(G.perspectiveCamera(fov, 1, near, 100), [0, 0, z])
}

export function quad(
  material: PageSurface,
  min: number[],
  max: number[],
  clusterId: string,
): { page: VisPage & HizPage & { matrix: Matrix4 }; geometry: Geometry } {
  const centre = new Float64Array(3)
  boxCenter(centre, 0, min[0], min[1], min[2], max[0], max[1], max[2])
  const z = centre[2]
  const geometry = new Geometry()
  geometry.setAttribute(
    'position',
    G.floatAttribute(
      [min[0], min[1], z, max[0], min[1], z, max[0], max[1], z, min[0], max[1], z],
      3,
    ),
  )
  geometry.setIndex(G.indices([0, 1, 2, 0, 2, 3]))
  // Rank 0 of the identity root; the oracles read that world on the page, as pages carried it.
  const page = {
    array: new Uint32Array([0, 1, 2, 0, 2, 3]),
    attributes: geometry.attributes,
    matrix: new Matrix4(),
    material: surfaceOf(material),
    clusterId,
    min,
    max,
    url: clusterId,
  }
  return { page, geometry }
}

const boxScratch = new Float64Array(HIZ_BOUNDS_VALUES)
/**
 * Single-box `HizBounds` adapter over the flat, batched `projectBoxesFlat`: `projectBoxToScreen`
 * was removed when the pipeline moved to the flat layout, but tests written for one box at a time
 * still want that shape. This calls the real (only) projection with a batch of one.
 */
export function projectBoxToScreen(
  min: number[],
  max: number[],
  matrix: Matrix4,
  camera: Camera | EngineCamera,
  viewport: [number, number],
): HizBounds {
  projectBoxesFlat(
    [{ min, max }],
    {
      roots: [{ world: matrix }],
      packed: [0],
      placement: { baseOfRoot: Int32Array.of(0), packedCount: 1 },
    },
    1,
    engineCamera(camera),
    viewport,
    boxScratch,
  )
  return {
    minX: boxScratch[0],
    minY: boxScratch[1],
    maxX: boxScratch[2],
    maxY: boxScratch[3],
    nearestDepth: boxScratch[4],
    clipsNear: boxScratch[5] !== 0,
  }
}

/** The Hi-Z pyramid of the depth `occluders`, placed at the identity, leave as `cam` sees them. */
export function occluderPyramid(occluders: VisPage[], cam: EngineCamera, size: [number, number]) {
  const locations = identityLocations(occluders.length)
  const ids = rasterVisibilityIds(occluders, locations, cam, size)
  return buildHizPyramid(visibilityDepth(ids, occluders, locations, cam, size), ...size)
}
