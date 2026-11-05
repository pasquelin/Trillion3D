import { length3 } from '../../../../math/src/vector/vector.ts'
import type { RayTracingTree } from '../../../../sdk-core/src/lighting/rayTracingTree.ts'
import type { MeshDistanceField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import type { AtlasState } from './atlasState.ts'
import { BOX_VALUES } from '../../../../math/src/geometry/box.ts'
import { sameElements } from '../../../../math/src/matrix/matrixElements.ts'
import { NO_DISTANCE_FIELD_ROOT } from '../../visibility/shader/castingMark.ts'
import { halfExtent, holding } from './objectBoxes.ts'
import { minimumAxisScale, objectWorldBox } from './objectRecords.ts'

/**
 * THE TABLE OF THE PLACEMENTS THAT HAVE A DISTANCE FIELD (`objectTracker.ts` keeps it level with the
 * cut's roots): the objects in the order of the GPU's records, the records to write, the regions
 * each change names for the global field to composite again. A placement is added to the atlas's meshes
 * (`AtlasState.reference`), a mesh freed when its last placement is gone.
 */

/** What the tracker reads of a cut's root. */
export interface TrackedRoot {
  readonly mesh?: number
  /** Set on the world DAG's root, which places no mesh itself (`hlodObjects.ts`). */
  readonly hlod?: unknown
  /** A stand-in for it (`hlodObjects.ts`): the field of an HLOD cell's actors it places, the instance
   *  of the world DAG it lies in and the rank of the cut's root it stands for. */
  readonly field?: MeshDistanceField
  readonly instance?: number
  readonly standsFor?: number
  /** Whether its primitive was cut at run time (`ClusterRoot.runtime`), and the tree its triangles are walked by: a field is built over them
   *  where none was compiled (`runtime/runtimeFields.ts`). */
  readonly runtime?: boolean
  readonly rayTracing?: RayTracingTree
  /** Whether the material of such a primitive is double-sided: its triangles are two-sided, as a compiled mesh's are. */
  readonly doubleSided?: boolean
  readonly world: { readonly elements: ArrayLike<number> }
  readonly worldAt?: number
  readonly parked?: boolean
  readonly hidden?: boolean
  /** The root's mark (`MARK_BITS`): how it casts, whether it is the world DAG's. */
  readonly mark?: number
  readonly drawDistance?: { readonly min: number; readonly max: number }
}

/** A placement in the scene's table. */
export interface TrackedObject {
  root: TrackedRoot
  rank: number
  readonly field: MeshDistanceField
  readonly asset: number
  version: number
  visible: boolean
  /** Whether the root is parked, as the record last took it (a parked root casts none). */
  parked: boolean
  moving: boolean
  /** The root's mark as the record last took it. */
  mark: number
  /** The world box, centimetres, and the world matrix, as the records last took them: the entry's
   *  own, written over in place, so read and never kept past a call. */
  readonly box: Float64Array
  readonly world: Float64Array
  /** What it is told apart by at that world (`keyAt`), spelled when it is asked: only a whole read
   *  of the roots asks, and a placement that moves is taken each frame. */
  readonly key: string
}

/** The two kinds of cache the global field keeps: the mostly static meshes', then the full one. */
export const CACHE_STATIC = 0
export const CACHE_FULL = 1

/** The regions changed since they were last taken, a flat list of boxes (six numbers each) for each cache. */
export type ModifiedBoxes = [number[], number[]]

/** What a key tells apart: a compiled mesh's field (one of its tiles) or cards, or an HLOD cell's. */
type Placed = Pick<MeshDistanceField, 'mesh' | 'hlodCell'> & { readonly tile?: number }

/** Everything a placement is told apart by: what it places — a compiled mesh's field (one of its tiles) or
 *  cards, or, in an instance of the world DAG, an HLOD cell's — and the world `m` it stands at. */
export const keyAt = (placed: Placed, root: TrackedRoot, m: ArrayLike<number>) => {
  const owner = placed.hlodCell ? `h${root.instance ?? 0}:` : ''
  return `${owner}${placed.mesh}.${placed.tile ?? 0}:${Array.from({ length: 16 }, (_, k) => m[k]).join(',')}`
}

/** The key of `placed` at the world `root` has now (`keyAt`). */
export const keyOf = (placed: Placed, root: TrackedRoot) => keyAt(placed, root, root.world.elements)

const shown = (root: TrackedRoot) => !(root.parked || root.hidden)

/** Whether a root is shown in the distance fields' scene: neither parked nor hidden, and not left out of it
 *  (`NO_DISTANCE_FIELD_ROOT`). */
export const rootVisible = (root: TrackedRoot) =>
  shown(root) && !((root.mark ?? 0) & NO_DISTANCE_FIELD_ROOT)

/** Whether a root's cards are captured: shown, and, where the rays are marched through the distance fields, in
 *  their scene; a device that traces its rays in hardware (`hardwareRayTracing`) captures the cards of an object
 *  whatever it says of the fields. */
export const cardRootVisible = (root: TrackedRoot, hardware: boolean) =>
  hardware ? shown(root) : rootVisible(root)

/** The table: its objects, the records to write, the regions changed. */
export interface ObjectTable {
  /** The objects in the order of the GPU's records; a removed one is replaced by the last. */
  readonly objects: TrackedObject[]
  readonly atlas: AtlasState
  readonly upload: Set<number>
  readonly modified: ModifiedBoxes
}

export const createObjectTable = (atlas: AtlasState): ObjectTable => ({
  objects: [],
  atlas,
  upload: new Set(),
  modified: [[], []],
})

const note = (table: ObjectTable, cache: number, box: Float64Array) =>
  table.modified[cache].push(box[0], box[1], box[2], box[3], box[4], box[5])
const cacheOf = (moving: boolean) => (moving ? CACHE_FULL : CACHE_STATIC)

// A placement's new box, filled and read within one call, which calls nothing back: a frame takes one
// for each placement that moved.
const measured = new Float64Array(BOX_VALUES)

/** Whether the scene keeps a root's placement of `field`; its world box is written into `out`, unless
 *  its scale alone leaves it out. */
function measureInto(
  out: Float64Array,
  root: TrackedRoot,
  field: MeshDistanceField,
  maxRadius: number,
) {
  if (!(minimumAxisScale(root.world.elements) >= 0.0001)) return false
  objectWorldBox(out, root.world.elements, field)
  return length3(halfExtent(out, 0), halfExtent(out, 1), halfExtent(out, 2)) < maxRadius
}

/** The world box of a root's placement of `field`, none where the scene leaves it out. */
export function measure(root: TrackedRoot, field: MeshDistanceField, maxRadius: number) {
  return measureInto(measured, root, field, maxRadius) ? measured.slice() : undefined
}

/** Object `at` taken out of the table, its asset let go, its region named; the last takes its place. */
export function removeObject(table: ObjectTable, at: number) {
  const { objects, upload } = table
  const gone = objects[at]
  note(table, cacheOf(gone.moving), gone.box)
  table.atlas.release(gone.asset)
  const last = objects.pop()!
  if (last !== gone) {
    objects[at] = last
    upload.add(at)
  }
  upload.delete(objects.length)
}

/** `root`'s placement of `field`, at rank `rank` of the roots and in `box`, which it keeps and writes
 *  over, added to the table. */
export function addObject(
  table: ObjectTable,
  rank: number,
  root: TrackedRoot,
  field: MeshDistanceField,
  box: Float64Array,
  moving: boolean,
) {
  const entry: TrackedObject = {
    root,
    rank,
    field,
    get key() {
      return keyAt(this.field, this.root, this.world)
    },
    box,
    moving,
    asset: table.atlas.reference(field),
    version: root.worldAt ?? 0,
    visible: rootVisible(root),
    parked: !!root.parked,
    mark: root.mark ?? 0,
    world: Float64Array.from({ length: 16 }, (_, k) => root.world.elements[k]),
  }
  table.upload.add(table.objects.length)
  table.objects.push(entry)
  note(table, cacheOf(moving), box)
}

// The box that holds both a moved placement's places, filled and read within one `updateObject`.
const both = new Float64Array(BOX_VALUES)

/** `box` named in the cache of `moving`, in both kinds where it began or stopped moving (`flipped`). */
function noteCaches(table: ObjectTable, flipped: boolean, moving: boolean, box: Float64Array) {
  if (flipped) note(table, cacheOf(!moving), box)
  note(table, cacheOf(moving), box)
}

/** The regions a change of `entry` to `box`, `visible`, `parked` and `moving` names: the box that holds
 *  both its places if they are near, else both; in both kinds of cache where it began or stopped moving. */
function noteChange(
  table: ObjectTable,
  entry: TrackedObject,
  box: Float64Array,
  visible: boolean,
  parked: boolean,
  moving: boolean,
) {
  const flipped = entry.moving !== moving
  // Any change of world names its regions, none rounded away: a slow turn's steps, each under a
  // tolerance, would otherwise leave the old poses in the field. The box follows from the world.
  const moved = !sameElements(entry.world, entry.root.world.elements)
  if (!moved) {
    if (flipped || entry.visible !== visible || entry.parked !== parked)
      noteCaches(table, flipped, moving, box)
  } else if (holding(both, entry.box, box)) noteCaches(table, flipped, moving, both)
  else {
    noteCaches(table, flipped, moving, entry.box)
    noteCaches(table, flipped, moving, box)
  }
}

/** `entry`, object `at`, taken to the state of its root, at rank `rank` and as `moving` says; false
 *  where the scene no longer keeps it, which leaves it as it was. */
export function updateObject(
  table: ObjectTable,
  entry: TrackedObject,
  at: number,
  rank: number,
  moving: boolean,
  maxRadius: number,
) {
  const { root } = entry
  if (!measureInto(measured, root, entry.field, maxRadius)) return false
  const visible = rootVisible(root)
  const parked = !!root.parked
  noteChange(table, entry, measured, visible, parked, moving)
  entry.world.set(root.world.elements)
  entry.box.set(measured)
  entry.rank = rank
  entry.version = root.worldAt ?? 0
  entry.visible = visible
  entry.parked = parked
  entry.moving = moving
  entry.mark = root.mark ?? 0
  table.upload.add(at)
  return true
}

/** The record indices to write, ascending; the set is emptied. */
export function takeUpload({ objects, upload }: ObjectTable) {
  const indices = [...upload].filter((i) => i < objects.length).sort((a, b) => a - b)
  upload.clear()
  return indices
}

/** The regions changed since the last call, per cache. */
export const takeModified = ({ modified }: ObjectTable): ModifiedBoxes => [
  modified[0].splice(0),
  modified[1].splice(0),
]
