import { multiplyMatrix4 } from '../../../../../math/src/matrix/matrix4.ts'
import { nodeCasting } from '../../../visibility/shader/castingMark.ts'
import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import type { Geometry } from '../../../../../sdk-core/src/world/geometry/geometry.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { PageSurface } from '../../../geometry/pages/surface.ts'
import type { DrawRanks, DrawSource } from '../../../geometry/selection/drawSource.ts'
import {
  createPlacementRows,
  growPlacementRows,
  rowColumn,
  seatMaxDrawDistance,
  seatRowSources,
  seatSourceColumn,
  writePlacementRow,
  type PlacementRows,
} from '../../../placement/rows/rows.ts'
import { MATRIX_VALUES } from '../../../../../math/src/batch/strides.ts'
import type { PageMesh } from '../../../geometry/pages/pageMesh.ts'
import { tableRankOf } from '../../../scene/host/prepared/materials.ts'
import type { LoadedModel } from './loadedModel.ts'
import { placedMatrix } from './placementPose.ts'
import { placedRowOf, rowCasting, rowSwitches, type PlacedRow } from './placedRows.ts'
import { markPlacerMoved, rowsPlacedBy } from '../../../placement/coplanar/placedSerial.ts'

/** A placement's world times a mesh's, made here before its row takes it. */
const composed = new Float64Array(MATRIX_VALUES)

/** What a placement's row of a source is written for: the placement, and the graph objects it
 *  hides (`placementHides`). */
type RowPlacement = {
  readonly model: LoadedModel | undefined
  readonly hides: ReadonlySet<Object3D>
}

/**
 * One drawn mesh of a loaded model, drawn at one row per placement of the model (`placeModel`): the
 * mechanism the cells' placed meshes use (`geometry/partition/rows.ts`). Row `k` is placement `k`'s
 * world times the mesh's world inside its graph as that placement poses it (`localOf`), which
 * stands in its own frame: the graph hangs from no node of the world (`PlacementRows.local`). Each
 * row draws the object its placement draws of the mesh (`placedRowOf`, `rows.sources`): the file's
 * mesh, or the placement's own — its flags, switches, weights, and its skeleton over the
 * placement's bones, which stand in that frame too —, so the deformation reads each placement's
 * skin and weights as a placed resource's. Each row is a root of its own, cut at its own distance;
 * every row draws the same pages.
 *
 * A placement that wears another material in one of the model's slots draws the mesh from a
 * VARIANT of it (`variant`): the same mesh, primitive, pages and rows' shape, its own surface —
 * what a world's batch of one resource worn with another material is (`../batches.ts`). Each
 * placement is shown in one of them, the others park its row (`../models/models.ts`).
 */
export class ModelMeshSource implements DrawSource {
  rows: PlacementRows
  readonly mesh: number | undefined
  readonly primitives: number | undefined
  /** The rank in the model's material table of the surface its file gave it (`tableRankOf`), the
   *  slot a placement dresses it by; none for a surface no table ranks. */
  readonly slot: number | undefined
  /** A cloth draws it (`DrawRanks.twoSided`): a surface it is given is read on both faces. */
  readonly cloth: boolean
  /** The source a variant stands in for; none on the source its file made. */
  readonly base: ModelMeshSource | undefined
  /** On the source its file made, its variants by the key of what they wear (`variant`). */
  readonly variants = new Map<object, ModelMeshSource>()
  private readonly drawn: PageMesh
  /** A variant's own surface, read in place of its mesh's. */
  private surface: PageSurface | undefined
  /** A variant let go of (`leave`). */
  private left = false
  /** What placed each row: its placement's model, whose number the coplanar layers order its row
   *  by (`rowsPlacedBy`); none for a row of no placement. */
  private readonly placers: (Object3D | undefined)[] = []
  constructor(drawn: PageMesh, ranks: DrawRanks, base?: ModelMeshSource) {
    this.drawn = drawn
    this.mesh = ranks.meshes
    this.primitives = ranks.primitives
    this.cloth = ranks.twoSided === true
    this.base = base
    this.slot = base ? base.slot : tableRankOf(drawn.material as PageSurface)
    this.rows = createPlacementRows(base?.rows.capacity ?? 1)
    this.rows.local = true
    const column = Array.from({ length: this.rows.capacity }, () => drawn)
    seatSourceColumn(this.rows, column)
    this.rows.sourceModels = new Set([drawn])
    rowsPlacedBy(this.rows, this.placers)
  }
  /** The variant of it that wears `surface`, kept under `key` — made the first time, every row
   *  parked, as many as its own —, and whether it was made now. */
  variant(key: object, surface: PageSurface) {
    const held = this.variants.get(key)
    if (held) return { source: held, made: false }
    const ranks = { meshes: this.mesh, primitives: this.primitives, twoSided: this.cloth }
    const source = new ModelMeshSource(this.drawn, ranks, this)
    source.surface = surface
    this.variants.set(key, source)
    return { source, made: true }
  }
  /** Whether a placement dressed this way (`dressed`, the variant it wears of each source its file
   *  made) is shown in this source: a variant let go of (`leave`) dresses none. */
  shows(dressed: ReadonlyMap<ModelMeshSource, ModelMeshSource> | undefined) {
    const worn = dressed?.get(this.base ?? this)
    const live = worn && !worn.left ? worn : undefined
    return this.base ? live === this : live === undefined
  }
  /** A variant no placement wears any more is let go of: its source makes another if asked. */
  leave() {
    this.left = true
    for (const [key, held] of this.base?.variants ?? [])
      if (held === this) this.base!.variants.delete(key)
  }
  get geometry(): Geometry {
    return this.drawn.geometry
  }
  get attributes() {
    return this.drawn.geometry.attributes
  }
  get dynamic() {
    return this.drawn.geometry.usage === 'dynamic'
  }
  get declaration() {
    return this.surface ?? this.drawn.material
  }
  get casting() {
    return nodeCasting(this.drawn)
  }
  wear(surface: PageSurface) {
    if (this.base) this.surface = surface
    else this.drawn.material = surface
  }
  /** The mesh's world within its graph as `model`'s placement poses it (`placedMatrix`), its
   *  file's where it does not: the local matrix the model's composition links its row by. */
  localOf(model: LoadedModel): Float64Array {
    return placedMatrix(model, this.drawn) ?? (this.drawn.matrixWorld.elements as Float64Array)
  }
  /** What every row of it a model's instances write carries, read once for all of them
   *  (`modelInstanceRows.ts`): the object they draw (`placedRowOf`), the mesh's world within the
   *  graph as they pose it (`localOf`), whether it is shown — none of `hides`, what the instances
   *  hide of their graph (`placementHides`) —, how it casts, and the distance it is drawn within
   *  (0: none). */
  copied(model: LoadedModel, hides: ReadonlySet<Object3D>) {
    const { drawn } = this,
      object = placedRowOf(model, drawn),
      switches = rowSwitches(object)
    return {
      object,
      local: this.localOf(model),
      shown: !hides.has(drawn),
      casting: rowCasting(object, switches),
      distance: switches.maxDrawDistance,
    }
  }
  /** A larger buffer of `capacity` rows: each row drawing the object it drew, each new one parked
   *  and drawing the file's mesh. */
  grown(capacity: number) {
    const before = this.rows.sources,
      rows = growPlacementRows(this.rows, capacity)
    const column = Array.from({ length: rows.capacity }, (_, k) => before?.[k] ?? this.drawn)
    seatSourceColumn(rows, column)
    rowsPlacedBy(rows, this.placers)
    return rows
  }
  /** Row `row` draws `object` (`placedRowOf`), the file's mesh when none is given, for `model`'s
   *  placement — one of its copies' —, which it is ordered by among objects of one plane
   *  (`rowsPlacedBy`). */
  draw(row: number, object: PlacedRow | Mesh<object> = this.drawn, model?: LoadedModel) {
    const sources = this.rows.sources as readonly (Mesh<object> | PlacedRow | null)[]
    seatRowSources(this.rows, sources, row, row + 1, object)
    if (this.placers[row] === model) return
    // Another placement on the row: its root looked at again, the order it reads with it. The
    // follow's reseat cannot tell: the row's object, the file's mesh, is the same for both.
    this.placers[row] = model
    markPlacerMoved(this.rows, row)
  }
  /** Rows `from` to `to` (excluded) held by a placement the scene holds, dressed in this source, or by none (`rows.taken`). */
  hold(from: number, to: number, held: boolean) {
    rowColumn(this.rows, 'taken').fill(held ? 1 : 0, from, to)
  }
  /** Rows `from` to `to` (excluded) parked, each drawing the file's mesh again: their placement
   *  is gone. */
  forget(from: number, to: number) {
    this.rows.live.fill(0, from, to)
    this.hold(from, to, false)
    seatRowSources(this.rows, this.rows.sources!, from, to, this.drawn)
    this.placers.fill(undefined, from, to)
  }
  /** Writes row `row` from the mesh as `placed`'s placement poses it: its `world` times the
   *  mesh's own (`localOf`) — unless the session composes it (`matrices` false) —, the object it
   *  draws (`placedRowOf`), whether it is shown — the placement `shown`, the mesh none of what it
   *  hides of its graph (`placementHides`) —, whether it casts, and far, and the distance it is
   *  drawn within (`seatMaxDrawDistance`), as that object says. With no placement — one gone —,
   *  its flags alone, the file's mesh drawn. */
  write(
    row: number,
    world: Float64Array | null,
    shown: boolean,
    matrices = true,
    placed?: RowPlacement,
  ) {
    const { rows, drawn } = this,
      model = placed?.model,
      object = model ? placedRowOf(model, drawn) : drawn
    this.draw(row, object, model)
    if (matrices && world) {
      const local = model ? this.localOf(model) : (drawn.matrixWorld.elements as Float64Array)
      rows.matrices.set(multiplyMatrix4(composed, world, local), row * MATRIX_VALUES)
    }
    const switches = rowSwitches(object)
    const live = shown && !placed?.hides.has(drawn)
    writePlacementRow(rows, row, null, live, rowCasting(object, switches))
    seatMaxDrawDistance(rows, row, switches.maxDrawDistance, false)
  }
}
