/**
 * THE OBJECT A PLACEMENT'S ROW OF A COMPILED MODEL DRAWS: what its row's readers read of it — its
 * flags and switches, its morph weights, the skeleton and the frame its joint matrices are made in
 * (`PlacementRows.sources`, `rootSource`, `deformation/placementSource.ts`). A placement that holds
 * nothing of its own draws the file's mesh, every placement the same, as before. One that does —
 * a node it built (`LoadedModel.getObjectByName`, `bone`, a clip, a body), or switches of its own
 * on the model — draws its own object of each mesh (`PlacedRow`): the placement's node of the mesh
 * where it built one, the file's mesh elsewhere, its skeleton over the placement's pose
 * (`placedSkeleton`), and the model's switches where the mesh leaves one at its default.
 */
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import {
  holdsOffsetSwitches,
  offsetSwitchesOf,
  type OffsetSwitches,
} from '../../../../../sdk-core/src/world/object/offsetSwitches.ts'
import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import { nodeCasting, SHADOWLESS_ROOT } from '../../../visibility/shader/castingMark.ts'
import type { SoftSource } from '../../../modules/deformation/soft/engine.ts'
import { placedNodes, type LoadedModel } from './loadedModel.ts'
import { isModelInstances } from './modelInstances.ts'
import { placedObject, placedSkeleton } from './placementPose.ts'
import type { Skeleton } from '../../../../../sdk-core/src/world/animation/engine.ts'
import { objectPlacedBy } from '../../../placement/coplanar/placedSerial.ts'

/** The switches of an object that holds none. */
const DEFAULTS = offsetSwitchesOf({})

/** Each mesh's switches over each model's, made once a pair of tables (`inherited`). */
const merged = new WeakMap<object, WeakMap<object, OffsetSwitches>>()

/** `own`'s switches, `from`'s where `own` holds the default: one table a pair of tables — a
 *  table is never written, a write makes another —, `own` itself while `from` holds none. */
function inherited(own: Readonly<OffsetSwitches>, from: Readonly<OffsetSwitches>) {
  if (from === DEFAULTS) return own
  if (own === DEFAULTS) return from
  let byFrom = merged.get(own)
  if (!byFrom) merged.set(own, (byFrom = new WeakMap()))
  let made = byFrom.get(from)
  if (!made) {
    const out: Record<string, unknown> = { ...own }
    for (const [key, value] of Object.entries(own))
      if (value === DEFAULTS[key as keyof OffsetSwitches])
        out[key] = from[key as keyof OffsetSwitches]
    out.revision = own.revision + from.revision
    byFrom.set(from, (made = out as unknown as OffsetSwitches))
  }
  return made
}

type Weighted = { morphTargetInfluences?: number[] }

/** A mesh of a model's file, whatever surface it wears. */
type FileMesh = Mesh<object>

/**
 * A mesh of a compiled model as one placement draws it (the module's head): every read follows
 * the placement as it stands now, nothing copied.
 */
export class PlacedRow {
  /** The placement, and the file's mesh it draws. */
  readonly model: LoadedModel
  readonly drawn: FileMesh
  /** The mesh as the placement poses it, once it holds a pose (`placedObject`). */
  #posed: ReturnType<typeof placedObject>
  /** Its skin over the placement's bones, once it holds a pose. */
  #skeleton: Skeleton | undefined
  constructor(model: LoadedModel, drawn: FileMesh) {
    this.model = model
    this.drawn = drawn
  }
  /** Read as a node's world (`matrixWorld.elements`): the row's object answers it. */
  get matrixWorld() {
    return this
  }
  /** The mesh's world within the model's graph as the placement poses it (`placedObject`): what
   *  its joint matrices are made in (`DeformedMesh.frame`). */
  get elements(): ArrayLike<number> {
    this.#posed ??= placedObject(this.model, this.drawn)
    return this.#posed?.matrix() ?? this.drawn.matrixWorld.elements
  }
  /** The placement's node of the mesh, which holds its flags, switches and weights; the file's
   *  mesh where it built none. */
  get node(): Object3D {
    return placedNodes(this.model).get(this.drawn) ?? this.drawn
  }
  /** Its switches: its node's, the model's where its node holds the default (`inherited`). */
  get switches(): Readonly<OffsetSwitches> {
    return inherited(offsetSwitchesOf(this.node), offsetSwitchesOf(this.model))
  }
  /** `switches`, where its node or its model holds one; none otherwise, as for any node that holds
   *  none (`geometry/rows/page/offsetRow.ts`, `switchesOfObject`). */
  get placedSwitches(): Readonly<OffsetSwitches> | undefined {
    const held = holdsOffsetSwitches(this.node) || holdsOffsetSwitches(this.model)
    return held ? this.switches : undefined
  }
  get castShadow() {
    return this.node.castShadow
  }
  get castsShadowMaps() {
    return this.node.castsShadowMaps
  }
  get farField() {
    return this.node.farField
  }
  /** The mesh's parent in the graph: the group of a mesh's primitives casts as one mesh
   *  (`nodeCasting`). */
  get parent() {
    return this.drawn.parent
  }
  get name() {
    return this.drawn.name
  }
  /** Its skin over the placement's bones (`placedSkeleton`), the file's while it holds no pose. */
  get skeleton() {
    if (this.#skeleton) return this.#skeleton
    const { skeleton } = this.drawn,
      own = skeleton && placedSkeleton(this.model, skeleton)
    if (own !== skeleton) this.#skeleton = own
    return own
  }
  /** The placement's weights: its node's own list, which its clips write. */
  get morphTargetInfluences() {
    return (this.node as Weighted).morphTargetInfluences
  }
  get waves() {
    return this.drawn.waves
  }
  get softSource() {
    return (this.drawn as { softSource?: SoftSource }).softSource
  }
  get bank() {
    return this.drawn.bank
  }
}

/** The object of each mesh of each placement, made once (`placedRowOf`). */
const rowsOf = new WeakMap<LoadedModel, Map<FileMesh, PlacedRow>>()

/** `model`'s own object of `drawn` (`PlacedRow`), made once a placement and mesh. */
function placedRow(model: LoadedModel, drawn: FileMesh) {
  let rows = rowsOf.get(model)
  if (!rows) rowsOf.set(model, (rows = new Map()))
  let row = rows.get(drawn)
  if (!row) {
    rows.set(drawn, (row = new PlacedRow(model, drawn)))
    // A cell's row draws it: it is placed when its model was (`placedSerial.ts`).
    objectPlacedBy(row, model)
  }
  return row
}

/**
 * What `model`'s row of `drawn` draws (the module's head): its own object of the mesh
 * (`PlacedRow`) once the placement holds a node or a switch of its own; else `drawn`, the file's
 * mesh. O(1).
 */
export function placedRowOf(model: LoadedModel, drawn: FileMesh): PlacedRow | FileMesh {
  if (!placedNodes(model).size && !holdsOffsetSwitches(model)) return drawn
  return placedRow(model, drawn)
}

/** The objects `model`'s cells draw its streamed core nodes' meshes as (`CellFrame.objects`):
 *  its own, from the row's seat on — a cell's row is seated once —, and back to the file's. */
export const streamedObjects = (model: LoadedModel) => ({
  object: (mesh: FileMesh) => placedRow(model, mesh) as unknown as FileMesh,
  mesh: (object: FileMesh) => rowMesh(object),
})

/** The switches the row object `object` is drawn with (`placedRowOf`). */
export const rowSwitches = (object: PlacedRow | FileMesh) =>
  object instanceof PlacedRow ? object.switches : offsetSwitchesOf(object)

/** How the row object `object` casts (`nodeCasting`), its switches read once. */
export const rowCasting = (object: PlacedRow | FileMesh, switches = rowSwitches(object)) =>
  nodeCasting(object, switches)

/** The file's mesh a row's object stands for: the graph object its rows hang from and a hit on
 *  it names (`nodeRows.ts`, `../raycast.ts`); any other object as it is. */
export const rowMesh = <T>(object: T | PlacedRow): T | FileMesh =>
  object instanceof PlacedRow ? object.drawn : object

/** A node that casts and casts into the shadow maps: what a model's own switches make of its
 *  casting alone (`rootCasting`). */
const CASTS = { castShadow: true, castsShadowMaps: true }
/** The bit of `rootCasting` that says the model holds switches: its rows read them through their
 *  objects (`PlacedRow`), above every casting bit. */
const HOLDS_SWITCHES = 1 << 16

/**
 * What every row of `model` takes of the model itself: the casting bits its switches give a mesh
 * that leaves them at their defaults, whether it holds any — its rows' objects are its own then —,
 * and `SHADOWLESS_ROOT` for a model's instances that cast no shadow. Its rows are written again
 * when it changes (`../poses/poseLinks.ts`), never for a switch they do not take.
 */
export function rootCasting(model: LoadedModel) {
  const held = holdsOffsetSwitches(model)
  const bits = held ? nodeCasting(CASTS, offsetSwitchesOf(model)) | HOLDS_SWITCHES : 0
  return isModelInstances(model) && !model.castShadow ? bits | SHADOWLESS_ROOT : bits
}
