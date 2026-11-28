/**
 * The rows a partitioned scene places its cells' nodes on. Each mesh the cells place is drawn by
 * one host mesh per primitive whose association carries an instance buffer (`placement/rows/rows.ts`):
 * a cell's node takes the same row in every one of them, and gives it back — parked — when its
 * cell leaves. The buffers are sized when a session opens, before its engines read them
 * (`sizeRows`), for every node its view can hold at once (`sizing.ts`, #575): only a reach or a
 * parent's stretch past that grows them, in place, under the engine that draws them.
 *
 * A row a cell draws from an animated core node's own mesh (`CellNode.source`) reads that node's
 * host mesh as its animation source — its skeleton, its morph weights —: the mesh's column of
 * sources (`PlacedMesh.sources`), which its rows' `sources` is, says which, row by row.
 */
import {
  createPlacementRows,
  growPlacementRows,
  type PlacementRows,
} from '../../placement/rows/rows.ts'
import { grownLength } from '../../../../math/src/sequence/resized.ts'
import { countBy } from '../../../../math/src/sequence/counts.ts'
import { nodeCasting } from '../../visibility/shader/castingMark.ts'
import type { PlacementGrowth } from '../../placement/engineSceneUpdates.ts'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { createChangedRuns, type ChangedRuns } from '../residency/ranges.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'

/** The association of a host mesh placed by rows: its mesh and primitive ranks, the rows, and
 *  whether a cloth draws it (`DrawRanks.twoSided`). */
export type RowLink = {
  meshes?: number
  primitives?: number
  placements?: PlacementRows
  twoSided?: boolean
}

/** The host meshes each streamed core node draws (`TableNode.streamed`), by its rank, each at its
 *  primitive's rank: what a row drawn from that node's own mesh reads (`CellNode.source`). */
export type StreamedMeshes = ReadonlyMap<number, readonly Mesh<object>[]>

/** One mesh the cells place: its primitives' links, sharing one row numbering, and the host mesh
 *  of each. */
export type PlacedMesh = {
  readonly links: readonly RowLink[]
  readonly nodes: readonly Object3D[]
  readonly free: number[]
  /** How each host mesh casts (`nodeCasting`) as its rows were last written. */
  readonly casting: number[]
  /** Per link, each row's animation source — the streamed core node's host mesh of that
   *  primitive a row is drawn from, `null` or unset for any other row —: the very column its rows'
   *  `sources` is (`PlacementRows.sources`), kept by a growth, read-only but to its one writer
   *  (`seatRowSources`). Absent for a mesh no streamed node draws. */
  readonly sources?: readonly (readonly (Mesh<object> | null)[])[]
  /** The rows that rest: placed, their place kept, drawing nothing — their cell only loaded and
   *  no HLOD 0 actor of it drawn (`placements.ts`, `activate`) —; made by the first that rests. */
  resting?: Set<number>
}

/** A placed mesh over `links` drawn by `nodes`, each given one parked row, its rows' animation
 *  sources `sources`, when some streamed node draws it. */
export function placedMesh(
  links: readonly RowLink[],
  nodes: readonly Object3D[] = [],
  sources?: PlacedMesh['sources'],
): PlacedMesh {
  // The cells column made with them: the tree knows a partition's rows by it, parked or not
  // (`../dag/placement/placementOrder.ts`, `partitionRow`).
  for (const link of links) link.placements = { ...createPlacementRows(1), cells: [] }
  const casting = nodes.map((node) => nodeCasting(node))
  return { links, nodes, free: [0], casting, ...(sources && { sources }) }
}

/** How many rows every buffer of `mesh` holds. */
export const capacityOf = (mesh: PlacedMesh) => mesh.links[0]?.placements?.capacity ?? 0

/** Sizes every buffer of each mesh rank of `needed` to hold that many rows at least, its rows
 *  kept: before its session's engines read them, or under one that grows them in place (`grow`,
 *  `placement/growth/growth.ts`), mesh by mesh, all its buffers at once. False when that session left a
 *  mesh as it was: the cells past its rows wait. */
export function sizeRows(
  meshes: ReadonlyMap<number, PlacedMesh>,
  needed: ReadonlyMap<number, number>,
  grow?: PlacementGrowth,
) {
  let sized = true
  for (const [rank, rows] of needed) {
    const mesh = meshes.get(rank)
    if (!mesh) continue // placing its cell refuses it (`PREPARED_SCENE_MISMATCH`)
    const held = capacityOf(mesh)
    if (rows <= held) continue
    const from = mesh.links.map((link) => link.placements!)
    if (grow && !grow.growsInPlace(from, grownLength(held, rows))) {
      sized = false
      continue
    }
    mesh.links.forEach((link, at) => {
      link.placements = growPlacementRows(from[at], rows)
      grow?.growPlacements(from[at], link.placements)
    })
    for (let row = capacityOf(mesh) - 1; row >= held; row--) mesh.free.push(row)
  }
  return sized
}

/** Whether each mesh a cell places — `ranks`, its parent's then its mesh's per node
 *  (`cellDecode.ts`) — has a free row for every one of its nodes; a mesh the partition does not
 *  place is refused by name. */
export function rowsFree(meshes: ReadonlyMap<number, PlacedMesh>, ranks: Int32Array, cell: string) {
  const needed = new Map<PlacedMesh, number>()
  for (let at = 1; at < ranks.length; at += 2) {
    const mesh = meshes.get(ranks[at])
    if (!mesh)
      throw new EngineError('PREPARED_SCENE_MISMATCH', `a scene cell places mesh ${ranks[at]}`, {
        cell,
      })
    countBy(needed, mesh, 1)
  }
  for (const [mesh, count] of needed) if (mesh.free.length < count) return false
  return true
}

/** Takes a free row of `mesh`. */
export const takeRow = (mesh: PlacedMesh) => mesh.free.pop()!

/** Parks `row` of every buffer of `mesh` and frees it, resting no more. */
export function releaseRow(mesh: PlacedMesh, row: number) {
  for (const link of mesh.links) link.placements!.live[row] = 0
  mesh.resting?.delete(row)
  mesh.free.push(row)
}

/**
 * The rows each buffer had written since the last `flush`, which tells the engine: the engine's one
 * changed list per buffer (`createChangedRuns`), never the range between its first and its last,
 * which the free list — last in, first out — spreads across the whole table. `flush` hands the engine
 * each run of consecutive written rows once, in ascending order, so the engine reads the rows written
 * and no other; a buffer's list is kept from one flush to the next, nothing allocated per frame.
 */
export function createTouchedRows() {
  const touched = new Map<RowLink, ChangedRuns>()
  return {
    touch(link: RowLink, row: number) {
      let rows = touched.get(link)
      if (!rows) touched.set(link, (rows = createChangedRuns()))
      rows.mark(row)
    },
    flush(update: (rows: PlacementRows, from: number, to: number) => void) {
      for (const [link, changed] of touched) {
        if (!changed.count) continue
        const { count, pairs } = changed.runs()
        for (let r = 0; r < count; r++) update(link.placements!, pairs[r * 2], pairs[r * 2 + 1])
        changed.clear()
      }
    },
    /** Nothing is told: the rows were read whole (a session placed anew); the lists are let go. */
    clear: () => touched.clear(),
  }
}
