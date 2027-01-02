import type { VisMaterial } from '../../visibility/materialType.ts'
import { surfaceEmitsLight } from '../../materials/surface/surfaceEmission.ts'
import { length3 } from '../../../../math/src/vector/vector.ts'
import type { RayTracingTree } from '../../../../sdk-core/src/lighting/rayTracingTree.ts'
import type { MeshField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import type { AtlasState } from './atlasState.ts'
import { BOX_VALUES } from '../../../../math/src/geometry/box.ts'
import { createMarkedList } from '../../../../math/src/sequence/markedList.ts'
import { createWrittenItems } from '../../geometry/selection/writtenItems.ts'
import { sameElements } from '../../../../math/src/matrix/matrixElements.ts'
import { NO_DISTANCE_FIELD_ROOT, NO_INDIRECT_ROOT } from '../../visibility/shader/castingMark.ts'
import { halfExtent, holding } from './objectBoxes.ts'
import { STAND_IN_OBJECT } from './layout.ts'
import { minimumAxisScale, objectWorldBox, type ObjectSource } from './objectRecords.ts'
import { holdBox, MAX_PARTIAL_REGIONS } from './regionBounds.ts'
import type { PlacementOf } from '../../placement/rows/rows.ts'

/**
 * THE TABLE OF THE PLACEMENTS THAT HAVE A DISTANCE FIELD (`objectTracker.ts` keeps it level with the
 * cut's roots): the objects in the order of the GPU's records, the records to write, the regions
 * each change names for the global field to composite again. A placement is added to the atlas's meshes
 * (`AtlasState.reference`), a mesh freed when its last placement is gone.
 */

/** What the placements read of a surface a root wears. */
interface WornSurface {
  readonly version: number
  readonly transparent: boolean
  readonly emissive: readonly number[]
  readonly graph?: VisMaterial['graph']
}

/** What the tracker reads of a cut's root. */
export interface TrackedRoot {
  readonly mesh?: number
  /** An HLOD actor's cell (`DagRoot.hlod`): it places no mesh itself (`hlodObjects.ts`). */
  readonly hlod?: { readonly cell: number; readonly layer: number }
  /** A stand-in for it (`hlodObjects.ts`): the field of its HLOD cell it places, the instance
   *  of the world's chain it lies in and the rank of its cell's actor's root, which it stands for. */
  readonly field?: MeshField
  readonly instance?: number
  readonly standsFor?: number
  /** Its own id among the HLOD actors' stand-ins: the instance of the chain and the cell's field, numbered once (`hlodObjects.ts`). */
  readonly standIn?: number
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
  /** Whether it is let go for good (`ClusterRoot.left`): retired, and drawn never again. */
  readonly left?: boolean
  /** The root's mark (`MARK_BITS`): how it casts, whether it is an HLOD actor. */
  readonly mark?: number
  /** The surface its placement wears (`ClusterRoot.worn`): whether it gives light (`surfaceEmitsLight`) flags its records. */
  readonly worn?: { readonly surface: WornSurface }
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
  /** The ranks of the other roots that place the same field at the same world, none where its root is alone: one of them
   *  places it where its root is retired (`rootsJoined.ts`). */
  others: readonly number[] | undefined
  /** The instance its records name (`ObjectSource.instance`, `gridInstance`), as they last took it: the
   *  object grid of the global field names the placement by it. */
  instance: number
  readonly field: MeshField
  readonly asset: number
  version: number
  visible: boolean
  /** Whether the root is parked, as the record last took it (a parked root casts none). */
  parked: boolean
  moving: boolean
  /** The root's mark, and the distances it is drawn at, as the record last took them. */
  mark: number
  drawDistance: TrackedRoot['drawDistance']
  /** Whether a root that places it wore a surface that gives light (`emitsOf`), as the record last took it. */
  emits: boolean
  /** The world box, centimetres, and the world matrix, as the records last took them: the entry's
   *  own, written over in place, so read and never kept past a call. A whole read of the roots
   *  finds the placement it stands for at that world (`placedIndex.ts`). */
  readonly box: Float64Array
  readonly world: Float64Array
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

/** The copies of the refined meshes a frame looks at, at most (`takeRefined`). */
const MOST_LOOKED = 8192

/** The copies of a mesh whose first field lands that name their region at once: the light waits for none of a mesh of few copies. */
const MOST_AT_ONCE = 16

const shown = (root: TrackedRoot) => !(root.parked || root.hidden)

/** The instance the records of `root`'s placement at rank `rank` of the roots name: its rank, or for
 *  the stand-in of an HLOD actor its own id (`STAND_IN_OBJECT`): one the streaming of the rows
 *  before it never moves, and that no other stand-in shares. */
const gridInstance = (root: TrackedRoot, rank: number) =>
  root.standIn === undefined ? rank : STAND_IN_OBJECT | root.standIn

const inScene = (parked: boolean | undefined, hidden: boolean | undefined, mark: number) =>
  !(parked || hidden) && !(mark & NO_DISTANCE_FIELD_ROOT)

/** Whether a root is shown in the distance fields' scene: neither parked nor hidden, and not left out of it
 *  (`NO_DISTANCE_FIELD_ROOT`). */
export const rootVisible = (root: TrackedRoot) => inScene(root.parked, root.hidden, root.mark ?? 0)

/** Whether one of the roots that place `entry` — its root and those of `roots` that share it, the primitives of one mesh —
 *  wears a surface that gives light, as the image shows it: one it still shows as it was (`ObjectTable.held`) gives what the
 *  record last took (`entry.emits`), whatever it is written to. */
export function emitsOf(
  { held }: Pick<ObjectTable, 'held'>,
  { root, others, emits }: Pick<TrackedObject, 'root' | 'others' | 'emits'>,
  roots: readonly TrackedRoot[],
) {
  for (let k = others ? others.length : 0; k >= 0; k--) {
    const surface = (k ? roots[others![k - 1]] : root)?.worn?.surface
    if (surface && (held(surface) ? emits : surfaceEmitsLight(surface))) return true
  }
  return false
}

/** Whether the flags, mark and draw distances of `root`, and the light it and the others of `roots` that place `entry` give, are
 *  those `entry` took: each read once, as a
 *  frame's poll of a scene's roots of many shapes pays for each read. A root drawn at other
 *  distances holds another record of them (`followDrawDistance`): it is told apart by identity. */
export function flagsLevel(
  table: ObjectTable,
  root: TrackedRoot,
  entry: TrackedObject,
  roots: readonly TrackedRoot[],
) {
  const { parked } = root
  const mark = root.mark ?? 0
  return (
    !!parked === entry.parked &&
    mark === entry.mark &&
    root.drawDistance === entry.drawDistance &&
    emitsOf(table, entry, roots) === entry.emits &&
    inScene(parked, root.hidden, mark) === entry.visible
  )
}

/** Whether a root's imprints are captured: shown, giving indirect light (no `NO_INDIRECT_ROOT`), and,
 *  where the rays are marched through the distance fields, in their scene; a device that traces its
 *  rays in hardware (`hardwareRayTracing`) captures the imprints of an object whatever it says of the
 *  fields. */
export const imprintRootVisible = (root: TrackedRoot, hardware: boolean) =>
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
  /** The asset of each field some object places. */
  readonly assetOf: Map<MeshField, number>
  /** The meshes that took a mip, each with its copies not looked at since (`takeRefined`). */
  readonly refining: Map<number, Iterator<TrackedObject, undefined>>
  /** The objects by the ranks whose writes can change them (`ownersOf`), kept as they come and go: a frame polls those its
   *  writes name. */
  readonly written: ReturnType<typeof createWrittenItems>
  /** The ranks of the roots that place nothing for now and may again — retired, or left out by their size —: a write of
   *  one, or a list that grows, reads it again (`rootsJoined.ts`). None let go for good. */
  readonly idle: Set<number>
  /** The ranks of the roots that shared a placement and stand elsewhere since: placed alone in the sync that finds them. */
  readonly strayed: Set<number>
  /** The placements of the roots that came to the list, till no root whose field landed waits: one of those may stand where one of
   *  these does (`claimCame`). */
  readonly came: TrackedObject[]
  /** The copies of a mesh that land a part a frame, not looked at since: `refining` walks them as they come, none before them again. */
  readonly landing: Map<number, TrackedObject[]>
  /** Whether the image still shows a surface as it was before its last write (`litSurfaces.ts`). */
  readonly held: (surface: object) => boolean
}
/** The rank whose writes can change `entry`: its root's, a stand-in's that of the world root it stands for. */
export const ownerOf = ({ root, rank }: TrackedObject) => root.standsFor ?? rank

/** The ranks whose writes can change `entry`: its root's (`ownerOf`), then those of the others that place it, of `roots`. */
export const ownersOf = (entry: TrackedObject, roots: readonly TrackedRoot[]) =>
  entry.others
    ? [ownerOf(entry), ...entry.others.map((rank) => roots[rank]?.standsFor ?? rank)]
    : [ownerOf(entry)]

/** An empty list of regions already of doubles, as a list that was left emptied is: a new `[]` would
 *  turn at its first box, sending every frame's pushes out to the builtin, each number boxed. */
function noBoxes() {
  const boxes = [0.5]
  boxes.length = 0
  return boxes
}

export const createObjectTable = (
  atlas: AtlasState,
  held: ObjectTable['held'] = () => false,
): ObjectTable => ({
  objects: [],
  atlas,
  upload: createMarkedList(),
  modified: [noBoxes(), noBoxes()],
  ofAsset: new Map(),
  assetOf: new Map(),
  refining: new Map(),
  written: createWrittenItems(),
  idle: new Set(),
  strayed: new Set(),
  came: [],
  landing: new Map(),
  held,
})

const note = (table: ObjectTable, cache: number, box: Float64Array) =>
  holdBox(table.modified[cache], MOST_NAMED, box, 0)
const cacheOf = (moving: boolean) => (moving ? CACHE_FULL : CACHE_STATIC)

// A placement's new box, filled and read within one call, which calls nothing back: a frame takes one
// for each placement that moved.
const measured = new Float64Array(BOX_VALUES)

/** Whether the scene keeps a root's placement of `field`; its world box is written into `out`, unless
 *  its scale alone leaves it out. */
function measureInto(out: Float64Array, root: TrackedRoot, field: MeshField, maxRadius: number) {
  if (!(minimumAxisScale(root.world.elements) >= 0.0001)) return false
  objectWorldBox(out, root.world.elements, field)
  return length3(halfExtent(out, 0), halfExtent(out, 1), halfExtent(out, 2)) < maxRadius
}

/** The world box of a root's placement of `field`, none where the scene leaves it out. */
export function measure(root: TrackedRoot, field: MeshField, maxRadius: number) {
  return measureInto(measured, root, field, maxRadius) ? measured.slice() : undefined
}

/** Object `at` taken out of the table, its asset let go, its region named; the last takes its place.
 *  A record listed past the end stays listed: `takeUpload` leaves it out, and the table reaches that
 *  index again only by an `addObject`, which lists it anyway. */
export function removeObject(table: ObjectTable, at: number, roots: readonly TrackedRoot[]) {
  const { objects, upload } = table
  const gone = objects[at]
  note(table, cacheOf(gone.moving), gone.box)
  table.atlas.release(gone.asset)
  const placed = table.ofAsset.get(gone.asset)!
  placed.delete(gone)
  if (!placed.size) {
    table.ofAsset.delete(gone.asset)
    table.assetOf.delete(gone.field)
    // Those that come back stand in another set, that a walk of this one would not meet.
    table.refining.delete(gone.asset)
    table.landing.delete(gone.asset)
  }
  const last = objects.pop()!
  table.written.lost(at, ownersOf(gone, roots), objects.length, ownersOf(last, roots))
  if (last !== gone) {
    objects[at] = last
    upload.add(at)
  }
}

/** `root`'s placement of `field`, at rank `rank` of `roots`, those at `others` with it, and in `box`, which it keeps and writes
 *  over, added to the table: its region named, or, where its mesh's first field `landed` over more than a few copies, looked at
 *  with those of the meshes that took a mip. */
export function addObject(
  table: ObjectTable,
  rank: number,
  root: TrackedRoot,
  field: MeshField,
  box: Float64Array,
  moving: boolean,
  landed = false,
  others?: readonly number[],
  roots: readonly TrackedRoot[] = [],
) {
  const entry: TrackedObject = {
    root,
    rank,
    others,
    instance: gridInstance(root, rank),
    field,
    box,
    moving,
    asset: table.atlas.reference(field),
    version: root.worldAt ?? 0,
    visible: rootVisible(root),
    parked: !!root.parked,
    mark: root.mark ?? 0,
    drawDistance: root.drawDistance,
    emits: emitsOf(table, { root, others, emits: false }, roots),
    // Copied whole: a call for each number is five times as long, over the copies of a mesh that lands.
    world: new Float64Array(root.world.elements),
  }
  table.upload.add(table.objects.length)
  table.written.own(table.objects.length, ownerOf(entry))
  table.objects.push(entry)
  const { ofAsset, refining, landing } = table
  const placed = ofAsset.get(entry.asset)?.add(entry) ?? new Set([entry])
  ofAsset.set(entry.asset, placed)
  if (placed.size === 1) table.assetOf.set(field, entry.asset)
  if (!landed || placed.size <= MOST_AT_ONCE) note(table, cacheOf(moving), box)
  // The others, where they are being looked at, have this one after them.
  else if (refining.has(entry.asset)) landing.get(entry.asset)?.push(entry)
  else {
    // The first past those named at once brings them: they are looked at with it.
    const landed = placed.size === MOST_AT_ONCE + 1 ? [...placed] : [entry]
    landing.set(entry.asset, landed)
    refining.set(entry.asset, landed.values())
  }
}

// The box that holds both a moved placement's places, filled and read within one `updateObject`.
const both = new Float64Array(BOX_VALUES)

/** `box` named in the cache of `moving`, in both kinds where it began or stopped moving (`flipped`). */
function noteCaches(table: ObjectTable, flipped: boolean, moving: boolean, box: Float64Array) {
  if (flipped) note(table, cacheOf(!moving), box)
  note(table, cacheOf(moving), box)
}

/** The regions a change of `entry` to `box`, `visible`, `parked`, `moving`, `instance` and `emits` names: the box
 *  that holds both its places if they are near, else both; in both kinds of cache where it began or
 *  stopped moving. One that stands where it stood names its box where anything the field holds of it
 *  changed: its kind of cache, whether it is in the scene, the instance the object grid names it by,
 *  whether it gives light — a lamp under the size the clipmaps keep is in their field for its light alone. */
function noteChange(
  table: ObjectTable,
  entry: TrackedObject,
  box: Float64Array,
  visible: boolean,
  parked: boolean,
  moving: boolean,
  instance: number,
  emits: boolean,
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
      entry.instance !== instance ||
      entry.emits !== emits
    )
      noteCaches(table, flipped, moving, box)
  } else if (holding(both, entry.box, box)) noteCaches(table, flipped, moving, both)
  else {
    noteCaches(table, flipped, moving, entry.box)
    noteCaches(table, flipped, moving, box)
  }
}

/** `entry`, object `at`, taken to the state of its root, at rank `rank` of `roots` and as `moving` says; false
 *  where the scene no longer keeps it, which leaves it as it was. */
export function updateObject(
  table: ObjectTable,
  entry: TrackedObject,
  at: number,
  rank: number,
  moving: boolean,
  maxRadius: number,
  roots: readonly TrackedRoot[],
) {
  const { root } = entry
  if (!measureInto(measured, root, entry.field, maxRadius)) return false
  const visible = rootVisible(root)
  const parked = !!root.parked
  const instance = gridInstance(root, rank)
  const emits = emitsOf(table, entry, roots)
  noteChange(table, entry, measured, visible, parked, moving, instance, emits)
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
  entry.emits = emits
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

/** The meshes `refined` names took a mip (`AtlasStep.refined`): their copies are looked at from the first, those a mip before
 *  left to look at with them, each once. */
export function noteRefined(
  { ofAsset, refining, landing }: ObjectTable,
  refined: ReadonlySet<number>,
) {
  for (const asset of refined) {
    const placed = ofAsset.get(asset)
    if (!placed) continue
    refining.set(asset, placed.values())
    landing.delete(asset)
  }
}

/** Hands `mark` the next shown copies of the meshes that took a mip: the field is composited from every mip a mesh holds. A frame
 *  looks at `most`, the rest left to the next ones. */
export function takeRefined(
  { refining, landing }: ObjectTable,
  mark: (copy: TrackedObject) => void,
  most = MOST_LOOKED,
) {
  let looked = 0
  for (const [asset, copies] of refining)
    for (;;) {
      if (looked++ === most) return
      const copy = copies.next().value
      if (!copy) {
        refining.delete(asset)
        landing.delete(asset)
        break
      }
      if (copy.visible) mark(copy)
    }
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
