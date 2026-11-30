import type { MeshField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import type { AtlasState } from './atlasState.ts'
import {
  addObject,
  createObjectTable,
  flagsLevel,
  measure,
  removeObject,
  updateObject,
  type ObjectTable,
  type TrackedRoot,
} from './objectTable.ts'
import { frameTakes } from './objectTakes.ts'
import {
  beginRead,
  createPlacedIndex,
  endRead,
  firstRank,
  listPlaced,
  placedAt,
  type PlacedIndex,
} from './placedIndex.ts'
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
export type RuntimeField = (root: TrackedRoot) => MeshField | undefined

/** Where `ask` hands a root's fields: nowhere, the asking alone starts a build. */
const NOWHERE = () => undefined

/** Hands `place` each field the tracker places `root`, at rank `rank`, as: the fields of its mesh,
 *  its tiles in the file's order, or the one it stands in for; for a root cut at run time, the one
 *  built for it; none where it has none. */
function wantedOf(
  fields: ReadonlyMap<number, readonly MeshField[]>,
  runtime: RuntimeField | undefined,
  root: TrackedRoot,
  rank: number,
  place: (rank: number, field: MeshField) => void,
) {
  if (root.field) place(rank, root.field)
  else if (root.runtime) {
    const built = runtime?.(root)
    if (built) place(rank, built)
  } else {
    const tiles = root.mesh === undefined ? undefined : fields.get(root.mesh)
    if (tiles) for (let tile = 0; tile < tiles.length; tile++) place(rank, tiles[tile])
  }
}

/** Reads the roots again as a whole, `listRoot` listing in `index` the fields each is placed as:
 *  the placements gone removed, the new ones added. */
function resync(
  table: ObjectTable,
  index: PlacedIndex<MeshField, TrackedRoot>,
  listRoot: (root: TrackedRoot, rank: number) => void,
  roots: readonly TrackedRoot[],
  moving: (rank: number) => boolean,
  maxRadius: number,
) {
  beginRead(index, roots)
  try {
    for (let rank = 0; rank < roots.length; rank++) {
      const root = roots[rank]
      // A generation a class move replaced: its live one, at the same world, places it.
      if (!root.retired) listRoot(root, rank)
    }
    const { objects } = table
    for (let at = objects.length - 1; at >= 0; at--) {
      const entry = objects[at]
      const same = placedAt(index, entry.field, entry.root, entry.world)
      if (same < 0 || index.placed[same] !== entry.field) removeObject(table, at)
      else {
        const rank = firstRank(index, same)
        entry.root = roots[rank]
        index.claimed[same] = 1
        if (!updateObject(table, entry, at, rank, moving(rank), maxRadius)) removeObject(table, at)
      }
    }
    for (let listed = 0; listed < index.count; listed++) {
      if (index.claimed[listed]) continue
      const rank = firstRank(index, listed)
      const root = roots[rank]
      const field = index.placed[listed]!
      const box = measure(root, field, maxRadius)
      if (box) addObject(table, rank, root, field, box, moving(rank))
    }
  } finally {
    endRead(index)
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

/** @internal The tracker's `sync` of the placements of `table`, `readWhole` reading the roots again
 *  as a whole where a poll cannot bring them level. */
export function createSync(
  table: ObjectTable,
  readWhole: (
    roots: readonly TrackedRoot[],
    moving: (rank: number) => boolean,
    maxRadius: number,
  ) => void,
) {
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
  return (
    roots: readonly TrackedRoot[],
    moving: (rank: number) => boolean,
    epoch: number,
    maxRadius: number,
    revision = NaN,
    writtenRank?: (write: number) => number,
  ) => {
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
      readWhole(roots, moving, maxRadius)
    }
    lastRevision = revision
  }
}

/** The tracker of a scene whose meshes' fields are `fields` (by compiled mesh, the tiles of each), over `atlas`; `runtime` gives the field of a root cut at run time. */
export function createObjectTracker(
  fields: ReadonlyMap<number, readonly MeshField[]>,
  atlas: AtlasState,
  runtime?: RuntimeField,
) {
  const table = createObjectTable(atlas)
  const { objects } = table
  // The roots `ask` last walked: walked again where `sync` would read them again as a whole.
  let askedRoots: readonly TrackedRoot[] | undefined
  let askedCount = -1
  let askedEpoch = NaN
  // What a whole read lists, and the steps that list each root's fields, made once.
  const index = createPlacedIndex<MeshField, TrackedRoot>()
  const listed = (rank: number, field: MeshField) => listPlaced(index, rank, field)
  const listRoot = (root: TrackedRoot, rank: number) =>
    wantedOf(fields, runtime, root, rank, listed)
  return {
    objects,
    /** Brings the placements level with `roots`; `epoch` changes when the scene changed shape, and
     *  `revision` (`rootsRevision`), where it is given, whenever a root may read otherwise: at the
     *  same one, no placement is polled, each being level with its root since the last sync. Where
     *  `writtenRank` (`rootsRevision.ts`) says what each of its moves named, only the placements
     *  those name are, as long as each named a rank and they are few enough for that to pay. */
    sync: createSync(table, (roots, moving, maxRadius) =>
      resync(table, index, listRoot, roots, moving, maxRadius),
    ),
    /** Asks what `sync` would ask of `roots` — the field of each root cut at run time, its build
     *  started the first time (`RuntimeField`) — and places nothing: what an image does while the
     *  global field cannot place a field yet (`scene.ts`), so a build runs while its passes
     *  compile, not from the image that can place it. A root a class move retired asks nothing, as
     *  `sync` reads none; the same roots at the same `epoch` are not walked again. */
    ask(roots: readonly TrackedRoot[], epoch: number) {
      if (!runtime || (roots === askedRoots && roots.length === askedCount && epoch === askedEpoch))
        return
      askedRoots = roots
      askedCount = roots.length
      askedEpoch = epoch
      for (let rank = 0; rank < roots.length; rank++)
        if (!roots[rank].retired) wantedOf(fields, runtime, roots[rank], rank, NOWHERE)
    },
    ...frameTakes(table),
  }
}
