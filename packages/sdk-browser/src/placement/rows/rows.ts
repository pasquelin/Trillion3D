/**
 * PLACEMENT ROWS: the instance buffer of one drawn resource.
 *
 * A resource — a primitive cut into pages, worn with one surface — is drawn at many places. Its
 * placements are not host nodes: they are rows of one buffer the owner writes, sixteen
 * column-major floats each, a flag saying whether the row places the resource or is parked, and one
 * saying whether it casts no shadow.
 * The engine reads each row IN PLACE: a cluster root's world matrix is a view on its row
 * (`placementWorld`), so a pose the owner writes is the pose the next frame reads, with nothing
 * copied. A parked row keeps its root in every table and is skipped by every cut: taking it back
 * is writing its matrix and raising its flag, never rebuilding a table.
 *
 * The capacity is the owner's decision; a resource that needs more rows than it holds is given a
 * larger buffer, which the session grows into in place where its engine can
 * (`../growth/growth.ts`), and waits otherwise, the owner saying it by name.
 */
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { AnimationBanks } from '../../../../sdk-core/src/scene/core/animationBanks.ts'
import type { MatrixElements } from '../../session/host/matrixElements.ts'
import type { DrawDistance, RootParent } from '../../geometry/selection/types.ts'
import type { ChangedRuns } from '../../geometry/residency/ranges.ts'
import {
  DRAW_DISTANCE_STRIDE,
  drawDistanceAt,
  writeDrawDistanceAt,
} from '../../geometry/dag/drawDistance.ts'
import { grownLength } from '../../../../math/src/sequence/resized.ts'
import { MATRIX_VALUES } from '../../../../math/src/batch/strides.ts'

/** The placement rows of mirrored meshes, one row per placed copy. */
export type PlacementRows = {
  /** Original owners of mirrored rows; their animation sources stay live when rows are reused. */
  readonly sources?: readonly (Mesh<object> | null)[]
  /** Meshes sharing this resource, including those waiting for a placement row. */
  sourceModels?: ReadonlySet<Mesh<object>>
  /** What placed each row of a loaded model's mesh, whose objects never enter the world: the coplanar layers order the row by
   *  its placer's number (`../coplanar/placedSerial.ts`). None for a row of no placement. */
  placed?: (Object3D | undefined)[]
  /** The rows given another placer since their root last followed them, by index: each is taken out as its root is looked at
   *  again. The row's object tells nothing, the file's mesh being the same for both placers. */
  placedAnew?: Set<number>
  /** Sixteen column-major floats per row, written by the owner. */
  readonly matrices: Float64Array
  /** 1 where the row places the resource, 0 where it is parked. */
  readonly live: Uint8Array
  /** Per row, how its mesh casts (`nodeCasting`): `SHADOWLESS_ROOT` where it casts no shadow (its
   *  `castShadow` is `false`), `SHADOW_MAPLESS_ROOT` where only the shadow maps leave it out
   *  (`castsShadowMaps` is `false`), and its other
   *  casting bits (up to `MARK_BITS.shadowMapless`), 0 where it casts alone. */
  readonly casting: Uint16Array
  /** Rows that fit before it grows. */
  readonly capacity: number
  /** The rows of the meshes of a loaded model (`session/world/models/models.ts`): each is the model's
   *  world times the mesh's world within the model's graph, whose bones stand in that graph's
   *  frame, never in the world's: a palette is read there (`DeformedMesh.frame`). */
  local?: true
  /** A blend item reads its rows (`../../blend/prepare.ts`): composed for that reader too
   *  (`../compose/composeReaders.ts`), never left to a root. Kept by a growth. */
  blended?: true
  /** Where each row a partition placed lies (`../../geometry/partition/rowCells.ts`): its cell, its rank
   *  among the cell's nodes, the placement of its model whose cells placed it (`instance`, 0 the
   *  first), its cell's HLOD 0 cell, and whether it draws as that cell's HLOD 0 actor — its cell
   *  past the main grid's loading range — rather than as the source mesh; a column of its own,
   *  made with a partition's rows (`placedMesh`), each unset while no cell holds it — what the
   *  placement tree knows a partition's row by (`../../geometry/dag/placement/placementOrder.ts`,
   *  `partitionRow`) —, absent for any other rows. A row of an HLOD cell's instanced actor
   *  (`../../geometry/hlod/hlodRows.ts`) lies in no cell (-1), its rank among the actor's rows,
   *  that HLOD cell as `hlod`, and its actor's HLOD level (`actor`). A cell's row knows the rank
   *  of its node in the model's source too (`source`): the node a hit on it names
   *  (`../../session/world/raycast.ts`). */
  cells?: (
    | {
        /** The cell the row lies in; -1 for a row of an HLOD cell's instanced actor. */
        cell: number
        /** The rank of the row's node among the cell's nodes. */
        node: number
        /** The placement of the model whose cells placed the row, 0 the first. */
        instance: number
        /** The HLOD 0 cell the row belongs to. */
        hlod: number
        /** Whether the row draws as its HLOD 0 actor rather than as the source mesh. */
        proxy: boolean
        /** The HLOD level of the actor, for a row of an HLOD cell's instanced actor. */
        actor?: number
        /** The rank of the row's node in the model's source: the node a hit on it names. */
        source?: number
      }
    | undefined
  )[]
  /** Per row of a loaded model's mesh, 1 while a placement the scene holds wears that mesh so: a parked row names the file's mesh whether
   *  its placement is hidden or gone. A column of its own, absent for any other rows; kept by a growth. */
  taken?: Uint8Array
  /** The rows whose cell moved since a backend last linked them to the HLOD 0 cell they lie in
   *  (`../../geometry/partition/rowCells.ts`, `takeCellsMoved`): one changed list, kept by a growth. */
  cellsMoved?: ChangedRuns
  /** The scene's animation banks the rows' tracks are items of, for the rows of a mesh that
   *  instanced skinned objects place (`../../../../sdk-core/src/scene/core/animationBanks.ts`). */
  banks?: AnimationBanks
  /** Per row, the item of `banks` it plays — the GPU poses it from that track —, -1 for none: a
   *  column of its own, absent until a cell places an instanced skinned object; kept by a growth. */
  tracks?: Int32Array
  /** Per row, the nearest and the farthest distance it is drawn at and 1 where it is one instance
   *  of an instanced mesh (`CellNode.drawDistance`, `DRAW_DISTANCE_STRIDE`), all 0 for none: a
   *  column of its own, absent until a cell places an object that names one; kept by a growth,
   *  cleared where a row is parked. */
  drawDistance?: Float32Array
  /** Per row, 1 when a view's primed depth draws it (`CellNode.farField`): a column of its own,
   *  absent until a cell places an object that sets it; kept by a growth. The primed draw's set
   *  (`../../frame/render/primeFarField.ts`) reads the flag from this column, never from a copy. */
  farField?: Uint8Array
  /** Per row, five floats — the error and the ball of the group that replaces its root, when its
   *  node is an instance of an assembly (`CellNode.rootParents`, the entry of this row's primitive),
   *  the radius 0 for none: a column of its own, absent until a cell places an instance; kept by a
   *  growth, cleared where a row is parked. THE ONE OWNER of a placement's group (#1618): its root,
   *  a packing and an adopted cut read it here (`rootParentOf`), none keeps a copy. */
  rootParent?: Float32Array
  /** The rows whose group (`rootParent`) changed since their root last followed them: each flips
   *  its root once it follows (`../update.ts`), which hands the group to the running cut. A row no
   *  root reads yet keeps its note until one does: at most one a row. */
  parentMoved?: Set<number>
  /** Per row, the mesh a run-time assembly merged it into, which draws in its stead once it gives
   *  way to its group (`seatRootParent`, `../../session/world/assemblies/merged.ts`): its seat read
   *  where it stands at each write of the row's words — a mesh moved holds a new one —, the GPU
   *  proving it drawn before the row's placement gives way (`STAND_IN_WORD`). Absent for a row whose group is an assembly's compiled
   *  into the scene: its clusters lie in the assembly's own primitive. Kept by a growth, cleared
   *  with the group. */
  standIns?: (StandIn | undefined)[]
  /** Per row, what a copy of a model's instances carries to its surfaces' graphs
   *  (`INSTANCE_DATA_STRIDE`): its random number in `[0, 1)` (`perInstanceRandom`), the fade
   *  group its object's cull distances are (`perInstanceFadeAmount`, `models/copyFades.ts`), 0 for
   *  none, and the centre of the whole copy's bounds in the row's mesh frame, which its fade is
   *  measured to — every mesh of a copy measuring to the same point — all 0 for a row of any other placement: a column of its own, absent
   *  until a copy is written; kept by a growth, cleared where a copy is parked. */
  instanceData?: Float32Array
  /** The rows whose copy's data changed since their placement's record was made from them: each
   *  marks its record once its root follows it (`webgpuPlacements.ts`), no other row. A row no root
   *  reads yet — parked, left out by the density, its cell not resident — keeps its note until one
   *  does: at most one a row, and a followed root pays one look-up for it. */
  instanceMoved?: Set<number>
}

/** @internal The values a row of the `rootParent` column takes: the error and the ball of a group. */
export const ROOT_PARENT_STRIDE = 5
/** The values a row of the `instanceData` column takes: the copy's random number, its fade group
 *  and the centre of the copy's bounds in the row's mesh frame. */
export const INSTANCE_DATA_STRIDE = 5

/** The optional columns of `PlacementRows`, one definition each: the values a row takes, `stride`,
 *  and how a column of `length` values — `stride` for each row — is made, every row unset: -1 for a
 *  track, 0 for the others. A column is made by the first row that names a value (`rowColumn`) and
 *  kept by a growth (`growPlacementRows`); each reader reads it where it lies, `undefined` meaning
 *  every row unset. */
const ROW_COLUMN_KINDS = {
  tracks: { stride: 1, make: (length: number) => new Int32Array(length).fill(-1) },
  drawDistance: {
    stride: DRAW_DISTANCE_STRIDE,
    make: (length: number) => new Float32Array(length),
  },
  farField: { stride: 1, make: (length: number) => new Uint8Array(length) },
  taken: { stride: 1, make: (length: number) => new Uint8Array(length) },
  rootParent: { stride: ROOT_PARENT_STRIDE, make: (length: number) => new Float32Array(length) },
  instanceData: {
    stride: INSTANCE_DATA_STRIDE,
    make: (length: number) => new Float32Array(length),
  },
} as const
const ROW_COLUMNS = Object.keys(ROW_COLUMN_KINDS) as (keyof typeof ROW_COLUMN_KINDS)[]
type RowColumnName = keyof typeof ROW_COLUMN_KINDS

/** Column `name` of `rows`, made at the rows' capacity, every row unset, when no row named a value
 *  before. */
export function rowColumn<K extends RowColumnName>(rows: PlacementRows, name: K) {
  const held = rows[name]
  if (held) return held as NonNullable<PlacementRows[K]>
  const { stride, make } = ROW_COLUMN_KINDS[name],
    made = make(stride * rows.capacity)
  Object.assign(rows, { [name]: made })
  return made as NonNullable<PlacementRows[K]>
}

/** A table of `capacity` rows, each parked, its rows drawn from `sources` when given. */
export function createPlacementRows(
  capacity: number,
  sources?: PlacementRows['sources'],
): PlacementRows {
  const rows = Math.max(1, capacity)
  return {
    ...(sources && { sources }),
    matrices: new Float64Array(rows * MATRIX_VALUES),
    live: new Uint8Array(rows),
    casting: new Uint16Array(rows),
    capacity: rows,
  }
}

/** A larger buffer for `needed` rows (`grownLength`): `before`'s rows copied first, drawn from its
 *  very column of sources, the new ones parked. */
export function growPlacementRows(before: PlacementRows | null, needed: number) {
  const rows = createPlacementRows(grownLength(before?.capacity ?? 0, needed), before?.sources)
  if (before) {
    rows.sourceModels = before.sourceModels
    rows.placed = before.placed
    rows.placedAnew = before.placedAnew
    if (before.local) rows.local = true
    if (before.blended) rows.blended = true
    rows.matrices.set(before.matrices)
    rows.live.set(before.live)
    rows.casting.set(before.casting)
    rows.cells = before.cells?.slice()
    rows.cellsMoved = before.cellsMoved
    rows.instanceMoved = before.instanceMoved
    rows.parentMoved = before.parentMoved
    rows.standIns = before.standIns
    rows.banks = before.banks
    for (const name of ROW_COLUMNS) {
      const held = before[name]
      if (held) rowColumn(rows, name).set(held)
    }
  }
  return rows
}

/** Row `row` of `rows` written as its owner writes it: its pose (`null` keeps the one it holds),
 *  whether it places the resource, how its mesh casts (`nodeCasting`). */
export function writePlacementRow(
  rows: PlacementRows,
  row: number,
  matrix: ArrayLike<number> | null,
  live: boolean,
  casting: number,
) {
  if (matrix) rows.matrices.set(matrix, row * MATRIX_VALUES)
  rows.live[row] = live ? 1 : 0
  rows.casting[row] = casting
}

/** The world matrix of row `index`: a view on the buffer, never a copy. */
export const placementWorld = (rows: PlacementRows, index: number): MatrixElements => ({
  elements: rows.matrices.subarray(index * MATRIX_VALUES, (index + 1) * MATRIX_VALUES),
})

/** What a root or a blended copy carries of the row it was collected from: the rows, and its rank
 *  in them. */
export type PlacementOf = { rows: PlacementRows; index: number }

/** True when `placement` names a row the owner parked: its draw is skipped, its place kept. */
export const rowParked = (placement: PlacementOf | undefined) =>
  !!placement && placement.rows.live[placement.index] === 0

/** True when `placement` names a parked row nothing holds: what it drew left the scene, or nothing took it yet. Nothing of it shows
 *  again but by what takes the row next. What is only hidden holds its row still: a cell by `cells`, a loaded model's placement by
 *  `taken`, a mesh by `sources`. A copy past its mesh's `count` may be told held: the page may raise the count again. */
export function rowFree(placement: PlacementOf | undefined) {
  if (!placement || !rowParked(placement)) return false
  const { rows, index } = placement
  if (rows.cells) return rows.cells[index] === undefined
  return rows.taken ? rows.taken[index] === 0 : rows.sources?.[index] === null
}

/** How `placement`'s row casts, as its mesh says (`nodeCasting`). */
export const rowCasting = (placement: PlacementOf) => placement.rows.casting[placement.index]

/** The random number of the copy `placement`'s row carries (`instanceData`), 0 for none: what its
 *  record, its blended items and the scene trace's words give its graphs. */
export const rowRandom = (placement: PlacementOf | undefined) =>
  placement?.rows.instanceData?.[INSTANCE_DATA_STRIDE * placement.index] ?? 0

/** The fade group of the copy `placement`'s row carries (`instanceData`), 0 for none. */
export const rowFadeGroup = (placement: PlacementOf | undefined) =>
  placement?.rows.instanceData?.[INSTANCE_DATA_STRIDE * placement.index + 1] ?? 0

/** The centre of the whole copy `placement`'s row belongs to, in the row's mesh frame
 *  (`instanceData`), into `into`: what the fade of each of its meshes is measured to; the origin for
 *  a row of no copy. */
export function rowCopyCentre<T extends Float64Array | Float32Array | number[]>(
  placement: PlacementOf | undefined,
  into: T,
): T {
  const column = placement?.rows.instanceData,
    at = INSTANCE_DATA_STRIDE * (placement?.index ?? 0) + 2
  for (let a = 0; a < 3; a++) into[a] = column?.[at + a] ?? 0
  return into
}

/** The distances `placement`'s row is drawn at, none for a row that names none. */
export const rowDrawDistance = ({ rows, index }: PlacementOf) =>
  drawDistanceAt(rows.drawDistance, index)

/** Row `row` of `rows` is drawn at `distance` from now on, at every distance for `undefined`; the
 *  column is made by the first row that names one. */
export function seatDrawDistance(
  rows: PlacementRows,
  row: number,
  distance: DrawDistance | undefined,
) {
  const column = distance ? rowColumn(rows, 'drawDistance') : rows.drawDistance
  if (column) writeDrawDistanceAt(column, row, distance)
}

/** The distances a mesh's rows are drawn at, written in place (`seatMaxDrawDistance`). */
const nodeDistance = { min: 0, max: 0, perInstance: false }

/**
 * Row `row` of `rows` drawn within `max` of the eye from now on — a node's `maxDrawDistance`, read
 * once by its caller for every row it writes —, as an object that names its draw distance is
 * (`seatDrawDistance`), each instance of an instanced mesh (`perInstance`) at its centre; at every
 * distance for `0`, the default, where no column is made.
 */
export function seatMaxDrawDistance(
  rows: PlacementRows,
  row: number,
  max: number,
  perInstance: boolean,
) {
  nodeDistance.max = max
  nodeDistance.perInstance = perInstance
  seatDrawDistance(rows, row, max > 0 ? nodeDistance : undefined)
}

/** The group that replaces the root of `placement`'s row, none for a row whose node is no instance
 *  of an assembly: a group's ball has a radius above 0 (an exact group has an error of 0 and is
 *  one), so a column's zero radius names none. */
export function rowRootParent({ rows, index }: PlacementOf): RootParent | undefined {
  const column = rows.rootParent,
    at = ROOT_PARENT_STRIDE * index
  if (!column || !(column[at + 4] > 0)) return undefined
  const sphere = [column[at + 1], column[at + 2], column[at + 3], column[at + 4]] as const
  return { error: column[at], sphere }
}

/** A seat of a mesh: its rows and its row, none while it holds none (`row` below 0). */
export type StandInSeat = {
  /** The batch the mesh sits in: its placement rows, `null` or left out while it has none. */
  readonly batch: { readonly rows?: PlacementRows | null }
  /** The row the mesh holds in its batch's placement rows, below 0 while it holds none. */
  readonly row: number
}

/** The mesh that stands in for a row's placement (`PlacementRows.standIns`): its seat as it stands
 *  now, none while it holds none — a seat a move replaces is never kept. */
export type StandIn = {
  /** The mesh's seat as it stands now, `undefined` while it holds none: a seat a move replaces is
   *  never kept. */
  readonly seat: () => StandInSeat | undefined
}

/** The mesh that stands in for `root`'s row, none for a row of a compiled assembly or no group. */
export const standInOf = (root: { placement?: PlacementOf }) =>
  root.placement?.rows.standIns?.[root.placement.index]

/** The group above the root of a placement: its row's (`PlacementRows.rootParent`), read where it
 *  lies; for a node placed at its own world, which no row places, its source's (`DagRoot.rootParent`). */
export const rootParentOf = (root: { placement?: PlacementOf; rootParent?: RootParent }) =>
  root.placement ? rowRootParent(root.placement) : root.rootParent

/** Rows `from` up to `to`, excluded, name no group above their root: those that named one noted
 *  moved (`PlacementRows.parentMoved`). */
export function clearRootParents(rows: PlacementRows, from: number, to: number) {
  const column = rows.rootParent
  if (!column) return
  for (let row = from; row < to; row++)
    if (column[ROOT_PARENT_STRIDE * row + 4] > 0) (rows.parentMoved ??= new Set()).add(row)
  column.fill(0, ROOT_PARENT_STRIDE * from, ROOT_PARENT_STRIDE * to)
  rows.standIns?.fill(undefined, from, to)
}

/** Row `row` of `rows` is an instance of an assembly whose root's group is `parent` from now on,
 *  none for any other row; the column is made by the first row that names one. `standIn`, the seat
 *  of the mesh a run-time assembly merged it into (`PlacementRows.standIns`), none for an assembly
 *  compiled into the scene. A group or a stand-in other than the row's notes it moved
 *  (`PlacementRows.parentMoved`); the same written again, nothing. */
export function seatRootParent(
  rows: PlacementRows,
  row: number,
  parent: RootParent | undefined,
  standIn?: StandIn,
) {
  const column = parent ? rowColumn(rows, 'rootParent') : rows.rootParent
  if (!column) return
  const at = ROOT_PARENT_STRIDE * row
  let moved = false
  for (let k = 0; k < ROOT_PARENT_STRIDE; k++) {
    const value = Math.fround((k ? parent?.sphere[k - 1] : parent?.error) ?? 0)
    if (column[at + k] !== value) moved = true
    column[at + k] = value
  }
  const held = parent ? standIn : undefined
  if (rows.standIns?.[row] !== held) {
    ;(rows.standIns ??= [])[row] = held
    moved = true
  }
  if (moved) (rows.parentMoved ??= new Set()).add(row)
}

/** How many times a row's far-field flag (`seatFarField`), the object it draws (`seatRowSources`)
 *  or the column a table's rows are drawn from (`seatSourceColumn`) changed: what the primed draw's
 *  set is read again by (`../../frame/render/primeFarField.ts`). */
let farFieldMoves = 0
export const rowFarFieldMoves = () => farFieldMoves

/** Row `row` of `rows` is a far-field row or not from now on; the column is made by the first row
 *  that is one. */
export function seatFarField(rows: PlacementRows, row: number, farField: boolean) {
  const held = farField ? rowColumn(rows, 'farField') : rows.farField
  if (!held || held[row] === (farField ? 1 : 0)) return
  held[row] = farField ? 1 : 0
  farFieldMoves++
}

/**
 * Rows `from` up to `to`, excluded, of `rows` draw `source`, written in `sources`, the column their
 * sources are — the table's own (`PlacementRows.sources`), a world's batch's owners, a partition
 * mesh's column (`PlacedMesh.sources`) —; a row out of the table, before its first or past its
 * capacity, is none of them, never written. The one writer of a row's source: every column is
 * read-only to every other module, cast writable here alone. The count its readers follow
 * (`rowFarFieldMoves`) moves once a call where a row's changed, compared by identity.
 */
export function seatRowSources<T>(
  rows: PlacementRows,
  sources: readonly T[],
  from: number,
  to: number,
  source: T,
) {
  const column = sources as T[],
    end = Math.min(to, rows.capacity)
  let moved = false
  for (let row = Math.max(from, 0); row < end; row++)
    if (column[row] !== source) {
      column[row] = source
      moved = true
    }
  if (moved) farFieldMoves++
}

/** The rows of `rows` are drawn from the column `sources` from now on (`PlacementRows.sources`):
 *  the one writer of a table's column past the one it was made with (`createPlacementRows`), the
 *  field read-only to every other module. Its readers read it again (`rowFarFieldMoves`) where it
 *  is another column than the one the table held. */
export function seatSourceColumn(rows: PlacementRows, sources: PlacementRows['sources']) {
  if (rows.sources !== sources) farFieldMoves++
  ;(rows as { sources?: PlacementRows['sources'] }).sources = sources
}
