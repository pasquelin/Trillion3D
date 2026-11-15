import type { MeshDistanceField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import type { AtlasState } from './atlasState.ts'
import { flagsOf } from './objectCasting.ts'
import {
  addObject,
  createObjectTable,
  flagsLevel,
  keyOf,
  measure,
  noteRefined,
  removeObject,
  takeModified,
  takeUpload,
  updateObject,
  type ObjectTable,
  type TrackedObject,
  type TrackedRoot,
} from './objectTable.ts'
import type { ObjectSource } from './objectRecords.ts'
import { rowCopyCentre, rowFadeGroup } from '../../placement/rows/rows.ts'
import { transformPointRow } from '../../../../math/src/vector/vector.ts'
import { createWrittenItems } from '../../geometry/selection/writtenItems.ts'

export { CACHE_FULL, CACHE_STATIC, type ModifiedBoxes, type TrackedRoot } from './objectTable.ts'

/**
 * THE PLACEMENTS OF THE SCENE THAT HAVE A DISTANCE FIELD, kept level with the cut's roots. The
 * tracker reads the roots as they are — the rows their owners write, the worlds the engine moves —,
 * never changing them: a root whose mesh has a field is a placement of each of its tiles (a long
 * mesh's field is several, each of a sub-box of its box; the roots that place the same mesh at the
 * same world, one for each primitive of a mesh, are one for each tile), and a placement is added,
 * updated or removed as its root appears, moves, is shown or hidden, starts or stops moving, or is
 * gone. A placement is added to the atlas's meshes (`AtlasState.reference`), a mesh freed when its
 * last placement is gone. The world DAG's root places no mesh: the HLOD cells' fields are placed by
 * stand-ins for it (`hlodObjects.ts`), while the cut draws their actors.
 *
 * Each change names the region of the world it changed, for the global field to composite again
 * (`takeModified`): the box of the placement added or removed; of one that moved, the box that
 * holds both its places if they are near, else both; of one that began or stopped moving, its box
 * in both kinds of cache; of one whose instance changed — its rank among the roots, which the field's
 * object grid names it by (`instanceOf`) —, its box. A world or a box that is not exactly the one the
 * record last took names its regions, however small the change; a root written again unchanged names
 * none. A placement larger than the radius the scene allows, or with a scale under 0.0001, is left
 * out.
 */

/** The field a root cut at run time has, none while it is being built or where it gets none (`runtime/runtimeFields.ts`). */
export type RuntimeField = (root: TrackedRoot) => MeshDistanceField | undefined

/** What the tracker places a root as: the fields of its mesh, its tiles in the file's order, or the one it stands in for; for a root cut at run
 *  time, the one built for it; none where it has none. */
const wantedOf = (
  fields: ReadonlyMap<number, readonly MeshDistanceField[]>,
  runtime: RuntimeField | undefined,
  root: TrackedRoot,
): readonly MeshDistanceField[] => {
  if (root.field) return [root.field]
  if (root.runtime) {
    const built = runtime?.(root)
    return built ? [built] : []
  }
  return (root.mesh === undefined ? undefined : fields.get(root.mesh)) ?? []
}

/** Reads the roots again as a whole: the placements gone removed, the new ones added. */
function resync(
  table: ObjectTable,
  wantedOfRoot: (root: TrackedRoot) => readonly MeshDistanceField[],
  roots: readonly TrackedRoot[],
  moving: (rank: number) => boolean,
  maxRadius: number,
) {
  const wanted = new Map<string, { rank: number; root: TrackedRoot; field: MeshDistanceField }>()
  roots.forEach((root, rank) => {
    // A generation a class move replaced stands at its live one's key: the live one places it.
    if (root.retired) return
    for (const field of wantedOfRoot(root)) {
      const key = keyOf(field, root)
      if (!wanted.has(key)) wanted.set(key, { rank, root, field })
    }
  })
  const { objects } = table
  for (let at = objects.length - 1; at >= 0; at--) {
    const entry = objects[at]
    const { key } = entry
    const same = wanted.get(key)
    if (!same || same.field !== entry.field) removeObject(table, at)
    else {
      entry.root = same.root
      wanted.delete(key)
      if (!updateObject(table, entry, at, same.rank, moving(same.rank), maxRadius))
        removeObject(table, at)
    }
  }
  for (const { rank, root, field } of wanted.values()) {
    const box = measure(root, field, maxRadius)
    if (box) addObject(table, rank, root, field, box, moving(rank))
  }
}

/** Polls placement `at`: false where its root is no longer the one that made it, or a class move
 *  retired it — another root, the one drawn now, places it. A removal takes the last placement in
 *  its place, which a walk from last to first has polled already. */
function pollAt(
  table: ObjectTable,
  at: number,
  roots: readonly TrackedRoot[],
  moving: (rank: number) => boolean,
  maxRadius: number,
) {
  const entry = table.objects[at]
  const root = roots[entry.rank]
  if (root !== entry.root || root.retired) return false
  const mv = moving(entry.rank)
  if ((root.worldAt ?? 0) === entry.version && flagsLevel(root, entry) && mv === entry.moving)
    return true
  if (!updateObject(table, entry, at, entry.rank, mv, maxRadius)) removeObject(table, at)
  return true
}

/** Polls the placements held, from last to first: false where a root is no longer the one that made
 *  it. */
function poll(
  table: ObjectTable,
  roots: readonly TrackedRoot[],
  moving: (rank: number) => boolean,
  maxRadius: number,
) {
  for (let at = table.objects.length - 1; at >= 0; at--)
    if (!pollAt(table, at, roots, moving, maxRadius)) return false
  return true
}

/** `poll` of the `count` placements `ascending` lists alone, from last to first: those of the others
 *  are level, a poll would change nothing of them, and a walk that changes one moves only a placement
 *  it has passed. So what it does, it does in the order of a poll of them all. */
function pollListed(
  table: ObjectTable,
  ascending: Int32Array,
  count: number,
  roots: readonly TrackedRoot[],
  moving: (rank: number) => boolean,
  maxRadius: number,
) {
  for (let k = count - 1; k >= 0; k--)
    if (!pollAt(table, ascending[k], roots, moving, maxRadius)) return false
  return true
}

/** A source written over for each record. */
type Source = { -readonly [K in keyof ObjectSource]: ObjectSource[K] }

const NO_FIELD = undefined as unknown as MeshDistanceField,
  NO_WORLD: readonly number[] = []

const emptySource = (): Source => ({
  world: NO_WORLD,
  field: NO_FIELD,
  asset: 0,
  instance: 0,
  flags: 0,
  drawDistance: undefined,
  drawScale: 1,
  instanceDrawDistances: true,
  cullCentre: undefined,
})

/** A copy's centre in its mesh's frame, then in the world. */
const local = new Float64Array(3),
  cull = new Float64Array(3)

/** The point the placement of `root` is culled at by its draw distance when it is a copy that fades
 *  (`ObjectSource.cullCentre`): its whole copy's centre carried by its world; none for any other. */
function cullCentreOf(root: TrackedRoot) {
  if (!rowFadeGroup(root.placement)) return undefined
  rowCopyCentre(root.placement, local)
  for (let r = 0; r < 3; r++)
    cull[r] = transformPointRow(root.world.elements, r, local[0], local[1], local[2])
  return cull
}

/** `source` written with what `entry`'s records are made of, its draw distances at `drawScale`, an
 *  instance's culling it as `instances` says. */
function fillSource(source: Source, entry: TrackedObject, drawScale: number, instances: boolean) {
  const { root } = entry
  source.world = root.world.elements
  source.field = entry.field
  source.asset = entry.asset
  source.instance = entry.instance
  source.flags = flagsOf(entry.visible, entry.parked, entry.moving, entry.mark)
  source.drawDistance = root.drawDistance
  source.drawScale = drawScale
  source.instanceDrawDistances = instances
  source.cullCentre = cullCentreOf(root)
  return source
}

/** What a frame takes of `table`: the records to write, the regions changed. */
function frameTakes(table: ObjectTable) {
  const { objects } = table
  // The one source the records are read from: a frame writes a record for each placement that moved.
  const source = emptySource()
  // The view distance's scale the records' draw distances were written at, and whether an
  // instance's culled it.
  let scaleWritten = 1,
    instancesWritten = true
  return {
    /** The view distance's scale the draw distances are taken at from now on (`viewDistanceFactor`),
     *  and whether an instance's cull it (`cutDrawDistanceCulling`): another of either writes the
     *  records of every placement that names one again. */
    drawScale(scale: number, instances: boolean) {
      if (scale === scaleWritten && instances === instancesWritten) return
      scaleWritten = scale
      instancesWritten = instances
      for (let at = 0; at < objects.length; at++) if (objects[at].drawDistance) table.upload.add(at)
    },
    /** The record indices to write, ascending; the list is emptied. */
    takeUpload: () => takeUpload(table),
    /** The records of `indices` from `from` on, not written this frame, to be written the next. The
     *  frame's records are written: the source lets go of what it read, a field no placement holds
     *  any longer included. */
    requeue(indices: readonly number[], from: number) {
      for (let at = from; at < indices.length; at++) table.upload.add(indices[at])
      source.field = NO_FIELD
      source.world = NO_WORLD
    },
    /** The regions changed since the last call, per cache. */
    takeModified: () => takeModified(table),
    /** The regions of the placements whose mesh took a mip (`noteRefined`). */
    noteRefined: (refined: ReadonlySet<number>) => noteRefined(table, refined),
    /** The source of object `index`'s records: the tracker's own, written over by the next call
     *  (`createObjectBuffers` reads each before it asks the next), so read and never kept. */
    sourceOf: (index: number): ObjectSource =>
      fillSource(source, objects[index], scaleWritten, instancesWritten),
  }
}

/** The tracker of a scene whose meshes' fields are `fields` (by compiled mesh, the tiles of each), over `atlas`; `runtime` gives the field of a root cut at run time. */
export function createObjectTracker(
  fields: ReadonlyMap<number, readonly MeshDistanceField[]>,
  atlas: AtlasState,
  runtime?: RuntimeField,
) {
  const table = createObjectTable(atlas)
  const { objects } = table
  let lastRoots: readonly TrackedRoot[] | undefined
  let lastCount = -1
  let lastEpoch = NaN
  let lastRevision = NaN
  const written = createWrittenItems()
  // Each placement reads its root, a stand-in that of the world root it stands for (`standsFor`).
  const owners = (visit: (item: number, owner: number) => void) => {
    for (let at = 0; at < objects.length; at++)
      visit(at, objects[at].root.standsFor ?? objects[at].rank)
  }
  return {
    objects,
    /** Brings the placements level with `roots`; `epoch` changes when the scene changed shape, and
     *  `revision` (`rootsRevision`), where it is given, whenever a root may read otherwise: at the
     *  same one, no placement is polled, each being level with its root since the last sync. Where
     *  `writtenRank` (`rootsRevision.ts`) says what each of its moves named, only the placements
     *  those name are, as long as each named a rank and they are few enough for that to pay. */
    sync(
      roots: readonly TrackedRoot[],
      moving: (rank: number) => boolean,
      epoch: number,
      maxRadius: number,
      revision = NaN,
      writtenRank?: (write: number) => number,
    ) {
      const shaped = roots !== lastRoots || roots.length !== lastCount || epoch !== lastEpoch
      if (!shaped && revision === lastRevision) return
      const from = lastRevision
      // A sync that throws half way leaves placements behind: the next one polls.
      lastRevision = NaN
      const level =
        !shaped &&
        (written.take(objects.length, owners, from, revision, writtenRank)
          ? pollListed(table, written.listed.list, written.listed.count, roots, moving, maxRadius)
          : poll(table, roots, moving, maxRadius))
      if (!level) {
        lastRoots = roots
        lastCount = roots.length
        lastEpoch = epoch
        written.forget()
        resync(table, (root) => wantedOf(fields, runtime, root), roots, moving, maxRadius)
      }
      lastRevision = revision
    },
    ...frameTakes(table),
  }
}
