// An oracle: the distance fields' tracker as it read the roots as a whole by text keys, before
// #983 — the key and the whole read —, over the engine's own table, at every image. Read by `placedIndex.test.ts` (the key) and
// `../surfaceAtlas/rereadPlay.fixture.ts` (the tracker).
import type { MeshField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import type { AtlasState } from './atlasState.ts'
import {
  addObject,
  createObjectTable,
  measure,
  removeObject,
  takeModified,
  takeUpload,
  updateObject,
  type ObjectTable,
  type TrackedRoot,
} from './objectTable.ts'
import type { RuntimeField } from './objectTracker.ts'

type Placed = Pick<MeshField, 'mesh' | 'hlodCell'> & { readonly tile?: number }

/** Everything a placement was told apart by, as the tables spelled it: what it places and, in an
 *  instance of the world DAG, the instance, then the sixteen numbers of the world `m`. */
export function keyAt(placed: Placed, root: TrackedRoot, m: ArrayLike<number>) {
  const owner = placed.hlodCell ? `h${root.instance ?? 0}:` : ''
  const numbers = Array.from({ length: 16 }, (_, k) => m[k]).join(',')
  return `${owner}${placed.mesh}.${placed.tile ?? 0}:${numbers}`
}

/** The key of `placed` at the world `root` has now. */
export const keyOf = (placed: Placed, root: TrackedRoot) => keyAt(placed, root, root.world.elements)

const wantedOf = (
  fields: ReadonlyMap<number, readonly MeshField[]>,
  runtime: RuntimeField | undefined,
  root: TrackedRoot,
): readonly MeshField[] => {
  if (root.field) return [root.field]
  if (root.runtime) {
    const built = runtime?.(root)
    return built ? [built] : []
  }
  return (root.mesh === undefined ? undefined : fields.get(root.mesh)) ?? []
}

function resync(
  table: ObjectTable,
  wantedOfRoot: (root: TrackedRoot) => readonly MeshField[],
  roots: readonly TrackedRoot[],
  moving: (rank: number) => boolean,
  maxRadius: number,
) {
  const wanted = new Map<string, { rank: number; root: TrackedRoot; field: MeshField }>()
  roots.forEach((root, rank) => {
    if (root.retired) return
    for (const field of wantedOfRoot(root)) {
      const key = keyOf(field, root)
      if (!wanted.has(key)) wanted.set(key, { rank, root, field })
    }
  })
  const { objects } = table
  for (let at = objects.length - 1; at >= 0; at--) {
    const entry = objects[at]
    const key = keyAt(entry.field, entry.root, entry.world)
    const same = wanted.get(key)
    if (!same || same.field !== entry.field) removeObject(table, at, roots)
    else {
      entry.root = same.root
      wanted.delete(key)
      if (!updateObject(table, entry, at, same.rank, moving(same.rank), maxRadius, roots))
        removeObject(table, at, roots)
    }
  }
  for (const { rank, root, field } of wanted.values()) {
    const box = measure(root, field, maxRadius)
    if (box) addObject(table, rank, root, field, box, moving(rank))
  }
}

/** The tracker as it stood, its sync and what a frame takes of its table. */
export function createHeadObjectTracker(
  fields: ReadonlyMap<number, readonly MeshField[]>,
  atlas: AtlasState,
  runtime?: RuntimeField,
) {
  const table = createObjectTable(atlas)
  return {
    objects: table.objects,
    /** The roots read again as a whole at every image. */
    sync: (roots: readonly TrackedRoot[], moving: (rank: number) => boolean, maxRadius: number) =>
      resync(table, (root) => wantedOf(fields, runtime, root), roots, moving, maxRadius),
    takeUpload: () => takeUpload(table),
    takeModified: () => takeModified(table),
  }
}
