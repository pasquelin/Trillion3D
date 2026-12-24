import { createViewHidden } from '../../frame/render/viewHidden.ts'
import { createDeformationFrame } from './frame.ts'
import { createWebgpuLightState } from '../../frame/backend/state/lights.ts'
import type { Matrix4 } from '../../../../sdk-core/src/world/math/matrix4.ts'
import type { ClusterRoot, PageRec } from '../../geometry/selection/types.ts'
import { createChangedRuns } from '../../geometry/residency/ranges.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { NO_RASTERS } from '../../materials/graph/graphRasters.ts'
import { createRootOffsets } from '../../frame/render/rootOffsets.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { createPlacementRows } from '../../placement/rows/rows.ts'

/**
 * The pages runtime `updateWebgpuDeformation` reads, around one deformation `frame`: placements
 * `selectionRoots`, no bank track, a light state that records every world box it is told changed
 * (`changed`, min then max) and the placements whose records were marked to be written again
 * (`marked`).
 */
export function deformationRuntime(
  world: Matrix4,
  frame: ReturnType<typeof createDeformationFrame>,
  selectionRoots: object[],
  extra: { vis?: object; run?: object; materialTable?: object } = {},
) {
  const lights = createWebgpuLightState()
  lights.mobility.ensure(1, () => world.elements)
  const changed: number[][] = [],
    marked: number[] = []
  Object.assign(lights.changes, {
    worldChanged: (min: ArrayLike<number>, max: ArrayLike<number>) => {
      changed.push([...Array.from(min), ...Array.from(max)])
    },
  })
  const rt = {
    vis: {
      deformation: {
        ...{ any: true, frame, base: 0, entryOf: (rank: number) => rank },
        recordRanks: selectionRoots.flatMap((_, rank) => (frame.bases[rank] ? [rank] : [])),
        tracks: { count: 0, plays: () => false },
        update: () => frame.update(),
      },
      concatPos: {},
      rasters: NO_RASTERS,
      rootOffsets: createRootOffsets(),
      materialTable: { offsetEpoch: 0, ...extra.materialTable },
      ...extra.vis,
    },
    gpu: { device: { queue: { writeBuffer() {} } } },
    lights,
    layout: {
      selectionRoots,
      clusters: { placementInfo: { mark: (rank: number) => marked.push(rank) } },
      rootIndex: { revision: 0 },
      ranksEpoch: 0,
      // What the views of a root's owner see of it (`followOffsets` writes it): the session's own list.
      viewHidden: createViewHidden(),
    },
    run: {
      movedWorlds: createChangedRuns(),
      gate: { cam: { eye: [0, 0, 0] }, revisions: { scene: 1 } },
      ...extra.run,
    },
    setup: {},
    blendState: {
      blendGpu: [],
      blendIndex: { revision: 0 },
      keyMoved: { from: Infinity, to: -1 },
    },
  } as unknown as WebgpuPagesRuntime
  return { rt, changed, marked }
}

/** A placement at `world` of the one page `rec`, whose boxes are the cube of half-side one, the
 *  record packed at rank 0 of it. */
export function unitRoot(world: Matrix4, rec: PageRec) {
  const root: Omit<ClusterRoot<PageRec>, 'world'> & { world: Matrix4 } = {
    world,
    pages: [rec],
    reach: 0,
    packedBase: 0,
    localBox: new Float64Array([-1, -1, -1, 1, 1, 1]),
    worldBox: new Float64Array([-1, -1, -1, 1, 1, 1]),
  }
  return root
}

/** `count` roots on rows of their own, the root of each rank `weightOf` gives a weight morphed by
 *  one target at that weight; the others take no record. */
export function morphedRoots(count: number, weightOf: (rank: number) => number | undefined) {
  const owners = Array.from({ length: count }, () => new Mesh())
  const rows = createPlacementRows(count, owners)
  rows.sourceModels = new Set(owners)
  return owners.map((mesh, index) => {
    const weight = weightOf(index)
    if (weight !== undefined)
      (mesh as unknown as { morphTargetInfluences: number[] }).morphTargetInfluences = [weight]
    return {
      pages: [{ drawSource: { node: mesh } }],
      world: mesh.matrixWorld,
      placement: { rows, index },
      deformation: weight === undefined ? null : { joints: [], targets: [2] },
      localBox: Float64Array.of(-1, -1, -1, 1, 1, 1),
    }
  }) as unknown as ClusterRoot<PageRec>[]
}
