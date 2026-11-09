/**
 * THE ONE CELL OF A PARTITION, PLACED AT EVERY COPY OF A MODEL'S INSTANCES
 * (`session/world/models/modelInstances.ts`). A full-scope compile partitions even a small model:
 * its objects stream on the main grid, all of them in one cell, the core holding none of its meshes
 * (`asset-compiler-rust/src/compiler/tables/partition.rs`). Copied as the reference's instanced
 * static mesh copies its mesh, that cell is the model's whole content, always there whatever the
 * view: each copy places every node of it on a row of its mesh as a cell does (`placements.ts`) —
 * its track, distances, far field and assembly parent seated (`seatRow`), drawn from its core
 * parent's own mesh where it says so (`rowSource`) —, each row knowing its node, the source node it
 * draws and its copy, the placement of the model it lies at (`RowCell.instance`: what a hit and a
 * target name, `rowCells.ts`), and lying in no cell file nor HLOD cell: always loaded, drawn as
 * itself (the world's links read it so, `../dag/worlds/worldLinks.ts`).
 *
 * The rows are the meshes' own, beside the rows the cells place: the copies hold theirs in the
 * partition's share (`PartitionShare.copies`), summed with every placement's view whenever the rows
 * are sized (`sizing.ts`), so neither runs the other short; they are taken from rows grown in place
 * under a running session (`sizeRows`) and given back parked. Their poses and flags are written by
 * their owner (`session/world/models/modelInstanceCellRows.ts`), never by the cells' frame. This code
 * is a family of its own, fetched with the first copies of such a model: it imports none of the
 * cells' modules, whose functions the partition lends it (`cellCopyKit.ts`).
 */
import { countBy } from '../../../../math/src/sequence/counts.ts'
import { MATRIX_VALUES } from '../../../../math/src/batch/strides.ts'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { PlacementGrowth } from '../../placement/engineSceneUpdates.ts'
import type { PlacementRows } from '../../placement/rows/rows.ts'
import { drawDistanceAt } from '../dag/drawDistance.ts'
import type { DrawDistance } from '../selection/types.ts'
import type { CellRows } from './cellDecode.ts'
import type { CellCopyKit, CopyParts } from './cellCopyKit.ts'
import { setRowCell } from './rowCells.ts'
import type { PlacedMesh, RowLink } from './rows.ts'

/** Who owns the rows of one link of a placed mesh, as the world's poses note the rows written
 *  (`session/world/poses/poseState.ts`, `RowsOwner`): its buffer as it stands, grown or not. */
export type CopiedRowsOwner = { readonly rows: PlacementRows }

/** A node of the cell as every copy places it: its mesh, the node it hangs under — the scene root
 *  for a node at the top of the file —, its pose there, the distances it is drawn at, the host
 *  meshes of the streamed core node its rows are drawn from, by primitive, if it says so, and the
 *  owner of each link's rows. */
export type CopiedNode = {
  readonly mesh: PlacedMesh
  readonly parent: Object3D
  readonly local: Float64Array
  readonly distance: DrawDistance | undefined
  readonly drawn: readonly Mesh<object>[] | undefined
  readonly owners: readonly CopiedRowsOwner[]
}

/** The owner of `link`'s rows, one a link whatever the nodes that place its mesh. */
const ownerOf = (link: RowLink): CopiedRowsOwner => ({
  get rows() {
    return link.placements!
  },
})

/** Each node of `content`, the cell file `url`, as every copy places it; a mesh the partition does
 *  not place, a track its banks lack or a streamed parent drawing no mesh refused by name, as a
 *  cell placing them is (`rowsFree`, `rowSource`). */
function copiedNodes(
  kit: CellCopyKit,
  { root, parents, meshes, streamed }: CopyParts['inputs'],
  content: CellRows,
  url: string,
) {
  const owners = new Map<PlacedMesh, CopiedRowsOwner[]>()
  return Array.from({ length: content.nodes }, (_, node): CopiedNode => {
    const parent = content.ranks[2 * node],
      mesh = meshes.get(content.ranks[2 * node + 1])
    if (!mesh)
      throw new EngineError(
        'PREPARED_SCENE_MISMATCH',
        `a scene cell places mesh ${content.ranks[2 * node + 1]}`,
        { cell: url },
      )
    let own = owners.get(mesh)
    if (!own) owners.set(mesh, (own = mesh.links.map(ownerOf)))
    return {
      mesh,
      parent: parent < 0 ? root : parents[parent],
      local: content.locals.subarray(MATRIX_VALUES * node, MATRIX_VALUES * (node + 1)),
      distance: drawDistanceAt(content.drawDistances, node),
      drawn: kit.rowSource(content, node, mesh, url, streamed).drawn,
      owners: own,
    }
  })
}

/**
 * The copies of `content`, the one cell of the partition whose `parts` place its rows, read from
 * `url`, through the cells' own machinery `kit`: `nodes` as every copy places them;
 * `take(key, first, count)` the rows of `count` copies for `key` — a model's instances —, copy `c`
 * lying at placement `first + c`, the row of its node `j` at `c · nodes + j` of what it returns;
 * `give(key, rows)` those rows parked and freed. Cost: O(nodes) made once; a take or a give
 * O(count · nodes · primitives), a growth of the meshes' rows at most.
 */
export function createCellCopies(
  kit: CellCopyKit,
  { inputs, share }: CopyParts,
  content: CellRows,
  url: string,
) {
  const nodes = copiedNodes(kit, inputs, content, url),
    { meshes } = inputs
  const { seatRow, parkRow, takeRow, sizeRows, capacityOf, summedNeeds } = kit
  const assemblies = kit.rootParentsByNode(content)
  return {
    nodes: nodes as readonly CopiedNode[],
    /** The rows of `count` copies taken for `key`, copy `c` at placement `first + c`, each seated as
     *  a cell seats its node; the meshes' rows grown first — in place under `grow`, the session
     *  reading them — to hold every placement's view and every copy's rows, those in use beside:
     *  `undefined`, nothing taken, when the session grows none. */
    take(key: object, first: number, count: number, grow?: PlacementGrowth) {
      const asked = new Map<number, number>()
      for (let node = 0; node < nodes.length; node++)
        countBy(asked, content.ranks[2 * node + 1], count)
      share.copies.set(key, asked)
      // The meshes the copies place alone are sized: for every view's rows and every copy's
      // together, and for the rows in use now beside the copies'.
      const summed = summedNeeds(share),
        needed = new Map<number, number>()
      for (const [rank, rows] of asked) {
        const mesh = meshes.get(rank)!
        const used = capacityOf(mesh) - mesh.free.length
        needed.set(rank, Math.max(summed.get(rank)!, used + rows))
      }
      if (!sizeRows(meshes, needed, grow)) {
        share.copies.delete(key)
        return undefined
      }
      const taken = new Int32Array(count * nodes.length)
      for (let copy = 0, at = 0; copy < count; copy++)
        for (let node = 0; node < nodes.length; node++, at++) {
          const { mesh, drawn, distance } = nodes[node]
          const row = (taken[at] = takeRow(mesh))
          const far = content.farFields?.[node] === 1
          seatRow(mesh, row, content.tracks[node], drawn, distance, far, assemblies.get(node))
          // One record for the row in every link, as a cell's.
          const source = content.sourceNodes?.[node]
          const lies = { cell: -1, node, instance: first + copy, hlod: -1, proxy: false, source }
          for (const link of mesh.links) setRowCell(link.placements!, row, lies)
        }
      return taken
    },
    /** `key`'s rows, `rows` as `take` gave them, parked and freed — their tracks, sources and
     *  distances cleared, lying nowhere —, the copies asking none of the meshes any more. */
    give(key: object, rows: Int32Array) {
      for (let at = 0; at < rows.length; at++) parkRow(nodes[at % nodes.length].mesh, rows[at])
      share.copies.delete(key)
    },
  }
}

export type CellCopies = ReturnType<typeof createCellCopies>
