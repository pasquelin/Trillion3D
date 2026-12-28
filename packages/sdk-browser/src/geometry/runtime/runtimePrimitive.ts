import type {
  CullingHierarchy,
  Page,
  Primitive,
} from '../../../../sdk-core/src/contracts/geometry.ts'
import { LINE_DEPTH_LAYER } from '../../../../sdk-core/src/lod/depthLayer.ts'
import type { PageCutPayload, RootTriangles } from '../../../../sdk-core/src/page/taskContracts.ts'
import { served } from '../streaming/served.ts'
import { cutPagesOffThread, type CutOrder } from '../work/host.ts'
import { sphereFromBoundsBatch } from '../../../../math/src/batch/culling.ts'
import { BOX_VALUES } from '../../../../math/src/geometry/box.ts'
import { drawnBounds, type DrawnShape } from '../../../../sdk-core/src/world/geometry/drawnKind.ts'

/** A runtime primitive, the addresses its pages are held at until `served.release` lets them go,
 *  and, for a level cut, the triangles its roots draw (`RootTriangles`), what an assembly climbs
 *  from. */
export type RuntimePrimitive = {
  primitive: Primitive
  urls: string[]
  roots?: RootTriangles
  /** The weights its skin named on joints its skeleton does not have, left out of its pages
   *  (`PageCutPayload.unknownJoints`). */
  unknownJoints?: PageCutPayload['unknownJoints']
  /** A stand-in's (`standIn.ts`): the error of its coarse triangles, in the mesh's units. */
  standIn?: number
  /** Its triangles' flat faces, made where they were cut (`PageCutPayload.flatFaces`). */
  flatFaces?: PageCutPayload['flatFaces']
  /** Its deformation past the budget of a mesh: no ray tree (`PageCutPayload.deformedTreeRefused`). */
  deformedTreeRefused?: PageCutPayload['deformedTreeRefused']
}

/** A dynamic primitive's held box: six numbers, the least corner then the greatest. */
export type HeldBox = Float64Array

/** The box and ball of dynamic page `k`: its own corners where they were cut, as `boxes` holds them
 *  (`BOX_VALUES` a page, `../../session/world/pageMotion.ts`). A rewrite moves them by at most its root's
 *  `reach`, which every cut grows this box by, as a deformation's; a row reads its page's box where
 *  its vertices are now (`PageRec.moved`). */
function restBounds(boxes: Float64Array, k: number) {
  const box = boxes.subarray(k * BOX_VALUES, (k + 1) * BOX_VALUES),
    sphere = new Float64Array(4)
  sphereFromBoundsBatch(sphere, box, 1)
  return { min: [...box.subarray(0, 3)], max: [...box.subarray(3)], sphere: [...sphere] }
}

/** `culling` with every node's box the one box all of a sprite's pages take. */
function spriteCulling(culling: CullingHierarchy, box: { min: number[]; max: number[] }) {
  const nodes = culling.nodes.slice()
  for (let at = 0; at < nodes.length; at += culling.stride)
    for (let a = 0; a < 3; a++) {
      nodes[at + a] = box.min[a]
      nodes[at + 3 + a] = box.max[a]
    }
  return { ...culling, nodes }
}

/** The pages of a cut, served at addresses of their own: the primitive a manifest lists, with the
 *  culling hierarchy the cut built over them (`runtimeCut.ts`). The
 *  pages of line quads draw one coplanar layer over the faces they lie on (`LINE_DEPTH_LAYER`).
 *  A sprite's pages all take the box its radius gives (`drawnBounds`), and so does every node.
 * With `boxes`, the primitive is dynamic: index pages alone, no geometry page — its vertices,
 *  read as floats from the host geometry, are rewritten in place —, each page bounded by its own
 *  corners where they were cut (`restBounds`). */
export function servePrimitive(cut: PageCutPayload, kind: DrawnShape, boxes?: Float64Array) {
  const urls: string[] = []
  const held = !!boxes
  const sprite = !boxes && drawnBounds(kind)
  const pages: Page[] = cut.pages.map((page, id) => ({
    id,
    ...served.page(page.index, page.indexSha256, urls),
    count: page.count,
    ...(boxes
      ? restBounds(boxes, id)
      : sprite || { min: page.min, max: page.max, sphere: page.sphere }),
    role: page.level === 0 ? 'exact' : 'coarse',
    start: page.start,
    level: page.level,
    lodError: page.lodError,
    parentError: page.parentError,
    parentSphere: page.parentSphere,
    group: page.group,
    source: page.source,
    ...(kind.lines && { depthLayer: LINE_DEPTH_LAYER }),
    ...(!held && {
      geometry: {
        ...served.page(page.geometry, page.geometrySha256, urls),
        vertexCount: page.vertexCount,
        indexCount: page.indexCount,
        flags: page.flags,
        uncompressedBytes: page.uncompressedBytes,
        // A page served alone is its streaming page's whole place in the pool.
        residentBytes: page.residentBytes,
        residentOffset: 0,
      },
    }),
  }))
  const primitive: Primitive = {
    mesh: 0,
    primitive: 0,
    pass: 'exact-clusters',
    clusterStrategy: 'dag-groups',
    pages,
    structure: {
      version: 1,
      roots: pages.filter((page) => page.parentError === null).map((page) => page.id),
      groups: cut.groups,
    },
    culling: sprite ? spriteCulling(cut.culling, sprite) : cut.culling,
    runtime: true,
    // Its tree is made with its cut, off the thread that draws (`geometry/work/task.ts`): a primitive with none is not met by a ray.
    ...(!held && cut.rayTracing && { rayTracing: cut.rayTracing }),
    ...(held && { dynamic: true }),
  }
  return { primitive, urls } satisfies RuntimePrimitive
}

/**
 * Cuts drawn triangles, packed by `packDrawn` and yielded, into engine pages at run time — in the
 * page worker, where one lives, by the same function on the main thread otherwise
 * (`runtimeCut.ts`), or recalled from the store that kept the same triangles' cut
 * (`cutStore.ts`) — and holds them in memory (`served.ts`). The pages then enter the session like
 * a compiled model's: read by the streamer at their address, held in the same pools under the
 * same budgets, evicted by the same rules; only their bytes come from memory, never the network.
 * A deformed one's reach is its cut's, measured over what its pages decode (`PageCutPayload`).
 * The workers take it in its `order` (`CutOrder`): where it stands in the view, how much it matters.
 * With `standIn`, the triangles' coarse version is cut instead (`standIn.ts`), its error said.
 */
export async function cutRuntimePrimitive(
  packed: ArrayBuffer,
  kind: DrawnShape,
  order?: CutOrder,
  standIn = false,
): Promise<RuntimePrimitive> {
  const cut = await cutPagesOffThread('cut', packed, false, order, standIn)
  const result = servePrimitive(cut, kind)
  if (cut.deformation) result.primitive.deformation = cut.deformation
  return {
    ...result,
    ...(cut.roots && { roots: cut.roots }),
    ...(cut.unknownJoints && { unknownJoints: cut.unknownJoints }),
    ...(cut.standIn !== undefined && { standIn: cut.standIn }),
    ...(cut.flatFaces && { flatFaces: cut.flatFaces }),
    ...(cut.deformedTreeRefused && { deformedTreeRefused: cut.deformedTreeRefused }),
  }
}

/** What an assembly draws: faces, no line nor sprite (`drawnBounds`). */
const FACES: DrawnShape = {}

/**
 * Merges placements of static parts into the levels above them, off the thread that draws
 * (`assembleRoots`, op `assemble`), and serves the pages: the primitive the assembly's placement
 * draws, and each placement's parent — the group that replaces its root, in its part's space, five
 * doubles, a radius of 0 for none. `packed` is `packAssembly`'s, yielded.
 */
export async function assembleRuntimePrimitive(packed: ArrayBuffer) {
  const cut = await cutPagesOffThread('assemble', packed)
  return { ...servePrimitive(cut, FACES), parents: cut.parents ?? new Float64Array(0) }
}
