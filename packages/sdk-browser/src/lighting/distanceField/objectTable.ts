import { length3 } from '../../../../math/src/vector/vector.ts'
import type { RayTracingTree } from '../../../../sdk-core/src/lighting/rayTracingTree.ts'
import type { MeshDistanceField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import type { AtlasState } from './atlasState.ts'
import { BOX_VALUES } from '../../../../math/src/geometry/box.ts'
import { createMarkedList } from '../../../../math/src/sequence/markedList.ts'
import { sameElements } from '../../../../math/src/matrix/matrixElements.ts'
import { NO_DISTANCE_FIELD_ROOT, NO_INDIRECT_ROOT } from '../../visibility/shader/castingMark.ts'
import { halfExtent, holding } from './objectBoxes.ts'
import { minimumAxisScale, objectWorldBox, type ObjectSource } from './objectRecords.ts'
import { holdBox, MAX_PARTIAL_REGIONS } from './regionBounds.ts'
import type { PlacementOf } from '../../placement/rows/rows.ts'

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
  /** Set on a generation a class move replaced (`ClusterRoot.retired`): parked for good beside the
   *  live one, which places the same mesh at the same world — it places nothing. */
  readonly retired?: boolean
  /** The root's mark (`MARK_BITS`): how it casts, whether it is the world DAG's. */
  readonly mark?: number
  /** The distances it is drawn at, as its records take them (`ObjectSource.drawDistance`). */
  readonly drawDistance?: ObjectSource['drawDistance']
  /** The row it reads: a copy of a model's instances carries its fade group and its whole copy's
   *  centre there (`PlacementRows.instanceData`), the point a copy that fades is culled at. */
  readonly placement?: PlacementOf
}

/** A placement in the scene's table. */
export interface TrackedObject {
  root: TrackedRoot
  rank: number
  /** The instance its records name (`ObjectSource.instance`, `instanceOf`), as they last took it: the
   *  object grid of the global field names the placement by it. */
  instance: number
  readonly field: MeshDistanceField
  readonly asset: number
  version: number
  visible: boolean
  /** Whether the root is parked, as the record last took it (a parked root casts none). */
  parked: boolean
  moving: boolean
  /** The root's mark, and the distances it is drawn at, as the record last took them. */
  mark: number
  drawDistance: TrackedRoot['drawDistance']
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
export type ModifiedBoxes = readonly [readonly number[], readonly number[]]

/** The regions named to a cache between two takes, at most: four times what a clipmap composites
 *  partially (`MAX_PARTIAL_REGIONS`), so a frame of that many changes reaches the clipmaps as each
 *  was named; past them, the last region grows to hold the rest: a frame that moves 96,000 copies
 *  of a forest names a bounded list, whatever the runs its copies were written in. */
const MOST_NAMED = 4 * MAX_PARTIAL_REGIONS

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

/** The instance the records of `root`'s placement at rank `rank` of the roots name: its rank, or for
 *  the stand-in of an HLOD cell's actors the rank of the world DAG's root it stands for. */
export const instanceOf = (root: TrackedRoot, rank: number) => root.standsFor ?? rank

const inScene = (parked: boolean | undefined, hidden: boolean | undefined, mark: number) =>
  !(parked || hidden) && !(mark & NO_DISTANCE_FIELD_ROOT)

/** @internal Whether a root is shown in the distance fields' scene: neither parked nor hidden, and not left out of it
 *  (`NO_DISTANCE_FIELD_ROOT`). */
export const rootVisible = (root: TrackedRoot) => inScene(root.parked, root.hidden, root.mark ?? 0)

/** Whether `root`'s flags, mark and draw distances are those `entry` took: each read once, as a
 *  frame's poll of a scene's roots of many shapes pays for each read. A root drawn at other
 *  distances holds another record of them (`followDrawDistance`): it is told apart by identity. */
export function flagsLevel(root: TrackedRoot, entry: TrackedObject) {
  const { parked } = root
  const mark = root.mark ?? 0
  return (
    !!parked === entry.parked &&
    mark === entry.mark &&
    root.drawDistance === entry.drawDistance &&
    inScene(parked, root.hidden, mark) === entry.visible
  )
}

/** Whether a root's cards are captured: shown, giving indirect light (no `NO_INDIRECT_ROOT`), and,
 *  where the rays are marched through the distance fields, in their scene; a device that traces its
 *  rays in hardware (`hardwareRayTracing`) captures the cards of an object whatever it says of the
 *  fields. */
export const cardRootVisible = (root: TrackedRoot, hardware: boolean) =>
  !((root.mark ?? 0) & NO_INDIRECT_ROOT) && (hardware ? shown(root) : rootVisible(root))

/** The table: its objects, the records to write, the regions changed. */
export interface ObjectTable {
  /** The objects in the order of the GPU's records; a removed one is replaced by the last. */
  readonly objects: TrackedObject[]
  readonly atlas: AtlasState
  /** The record indices to write, each once, as they came (`takeUpload`). */
  readonly upload: ReturnType<typeof createMarkedList>
  readonly modified: [number[], number[]]
  /** The objects of each asset, whatever their index: a mesh's placements are found without a walk of the table. */
  readonly ofAsset: Map<number, Set<TrackedObject>>
}

/** An empty list of regions already of doubles, as a list that was left emptied is: a new `[]` would
 *  turn at its first box, sending every frame's pushes out to the builtin, each number boxed. */
function noBoxes() {
  const boxes = [0.5]
  boxes.length = 0
  return boxes
}

export const createObjectTable = (atlas: AtlasState): ObjectTable => ({
  objects: [],
  atlas,
  upload: createMarkedList(),
  modified: [noBoxes(), noBoxes()],
  ofAsset: new Map(),
})

const note = (table: ObjectTable, cache: number, box: Float64Array) =>
  holdBox(table.modified[cache], MOST_NAMED, box, 0)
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

/** Object `at` taken out of the table, its asset let go, its region named; the last takes its place.
 *  A record listed past the end stays listed: `takeUpload` leaves it out, and the table reaches that
 *  index again only by an `addObject`, which lists it anyway. */
export function removeObject(table: ObjectTable, at: number) {
  const { objects, upload } = table
  const gone = objects[at]
  note(table, cacheOf(gone.moving), gone.box)
  table.atlas.release(gone.asset)
  const placed = table.ofAsset.get(gone.asset)!
  placed.delete(gone)
  if (!placed.size) table.ofAsset.delete(gone.asset)
  const last = objects.pop()!
  if (last !== gone) {
    objects[at] = last
    upload.add(at)
  }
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
    instance: instanceOf(root, rank),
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
    drawDistance: root.drawDistance,
    world: Float64Array.from({ length: 16 }, (_, k) => root.world.elements[k]),
  }
  table.upload.add(table.objects.length)
  table.objects.push(entry)
  note(table, cacheOf(moving), box)
  const placed = table.ofAsset.get(entry.asset)
  if (placed) placed.add(entry)
  else table.ofAsset.set(entry.asset, new Set([entry]))
}

// The box that holds both a moved placement's places, filled and read within one `updateObject`.
const both = new Float64Array(BOX_VALUES)

/** `box` named in the cache of `moving`, in both kinds where it began or stopped moving (`flipped`). */
function noteCaches(table: ObjectTable, flipped: boolean, moving: boolean, box: Float64Array) {
  if (flipped) note(table, cacheOf(!moving), box)
  note(table, cacheOf(moving), box)
}

/** The regions a change of `entry` to `box`, `visible`, `parked`, `moving` and `instance` names: the box
 *  that holds both its places if they are near, else both; in both kinds of cache where it began or
 *  stopped moving. One that stands where it stood names its box where anything the field holds of it
 *  changed: its kind of cache, whether it is in the scene, the instance the object grid names it by. */
function noteChange(
  table: ObjectTable,
  entry: TrackedObject,
  box: Float64Array,
  visible: boolean,
  parked: boolean,
  moving: boolean,
  instance: number,
) {
  const flipped = entry.moving !== moving
  // Any change of world names its regions, none rounded away: a slow turn's steps, each under a
  // tolerance, would otherwise leave the old poses in the field. The box follows from the world.
  const moved = !sameElements(entry.world, entry.root.world.elements)
  if (!moved) {
    if (
      flipped ||
      entry.visible !== visible ||
      entry.parked !== parked ||
      entry.instance !== instance
    )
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
  const instance = instanceOf(root, rank)
  noteChange(table, entry, measured, visible, parked, moving, instance)
  entry.world.set(root.world.elements)
  entry.box.set(measured)
  entry.rank = rank
  entry.instance = instance
  entry.version = root.worldAt ?? 0
  entry.visible = visible
  entry.parked = parked
  entry.moving = moving
  entry.mark = root.mark ?? 0
  entry.drawDistance = root.drawDistance
  table.upload.add(at)
  return true
}

const NO_INDICES: readonly number[] = []

/** `indices`, all distinct, ascending: a poll lists them falling, which one walk spares a sort. */
function ascending(indices: number[]) {
  const { length } = indices
  let at = 1
  while (at < length && indices[at] < indices[at - 1]) at++
  return at >= length ? indices.reverse() : indices.sort((a, b) => a - b)
}

/** The regions of the placements of the meshes `refined` names (`AtlasStep.refined`): the field is composited from every mip
 *  a mesh holds, so each shown placement of a mesh that took one names its box, as a change of its shape. */
export function noteRefined(table: ObjectTable, refined: ReadonlySet<number>) {
  for (const asset of refined)
    for (const entry of table.ofAsset.get(asset) ?? [])
      if (entry.visible) note(table, cacheOf(entry.moving), entry.box)
}

/** The record indices to write, ascending; the list is emptied. A still frame takes none and makes nothing. */
export function takeUpload({ objects, upload }: ObjectTable): readonly number[] {
  const { count, list } = upload
  if (!count) return NO_INDICES
  const indices = new Array<number>(count)
  let kept = 0
  for (let at = 0; at < count; at++) if (list[at] < objects.length) indices[kept++] = list[at]
  indices.length = kept
  upload.clear()
  return ascending(indices)
}

const NO_BOXES: ModifiedBoxes = [[], []]

/** The regions changed since the last call, per cache: the lists themselves, the table starting new
 *  ones. A still frame takes none and makes nothing. */
export function takeModified({ modified }: ObjectTable): ModifiedBoxes {
  const fromStatic = modified[0],
    fromFull = modified[1]
  if (!fromStatic.length && !fromFull.length) return NO_BOXES
  modified[0] = noBoxes()
  modified[1] = noBoxes()
  return [fromStatic, fromFull]
}
