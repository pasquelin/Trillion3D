import type { MeshField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import {
  addObject,
  measure,
  ownerOf,
  removeObject,
  updateObject,
  type ObjectTable,
  type TrackedObject,
  type TrackedRoot,
} from './objectTable.ts'
import {
  beginRead,
  endRead,
  firstRank,
  otherRanks,
  placedAt,
  sameWorld,
  type PlacedIndex,
} from './placedIndex.ts'

/**
 * THE ROOTS THAT CAME TO A LIST, PLACED ALONE: those it grew by, and those that placed nothing and
 * may now (`ObjectTable.idle`). A whole read of the roots finds every other placement as it is, so
 * an object added to a world, or taken out of it, costs its own placements and the copies of its
 * meshes, never the world's.
 *
 * A root that came may stand where a placement held does — the generation a class move brought, at
 * the world of the one it replaced; a second primitive of its mesh —: the placement stays, its field
 * with it, handed over where its root is retired (`handOver`).
 */

/** What a sync places roots with: the table, the index it lists them in, and how one is listed. */
export interface Placing {
  readonly table: ObjectTable
  readonly index: PlacedIndex<MeshField, TrackedRoot>
  readonly listRoot: (root: TrackedRoot, rank: number) => void
}
/** What the roots are read by: the list, whether a rank is often moving, the largest radius kept. */
export interface RootsRead {
  readonly roots: readonly TrackedRoot[]
  readonly moving: (rank: number) => boolean
  readonly maxRadius: number
}

/** The roots whose field just did land: every one, or those of a set. */
export type Landed = true | ReadonlySet<TrackedRoot> | undefined

/** `rank`, whose root `root` places nothing now, unless it is let go for good. */
export function idleRank(idle: Set<number>, rank: number, root: TrackedRoot | undefined) {
  if (root && !root.left) idle.add(rank)
}

/** Object `at` taken out, its roots placing nothing for now. */
export function takeOut(table: ObjectTable, at: number, roots: readonly TrackedRoot[]) {
  const { rank, others } = table.objects[at]
  idleRank(table.idle, rank, roots[rank])
  others?.forEach((other) => idleRank(table.idle, other, roots[other]))
  removeObject(table, at)
}

/** Adds the placement `index` lists at `listed`, of the root of its first rank, where it is measured; `landed`, where its field
 *  just did (`addObject`). */
export function addListed(
  { table, index }: Placing,
  listed: number,
  { roots, moving, maxRadius }: RootsRead,
  landed: Landed,
) {
  const rank = firstRank(index, listed),
    others = otherRanks(index, listed),
    field = index.placed[listed]!,
    box = measure(roots[rank], field, maxRadius)
  if (box) {
    const just = landed === true || !!landed?.has(roots[rank])
    return addObject(table, rank, roots[rank], field, box, moving(rank), just, others)
  }
  idleRank(table.idle, rank, roots[rank])
  others?.forEach((other) => idleRank(table.idle, other, roots[other]))
}

/** `entry`, object `at`, whose root is retired: placed by another root that stands where it does and
 *  is drawn, else taken out. False where one of those moved away, which a whole read tells. */
export function handOver(table: ObjectTable, entry: TrackedObject, at: number, read: RootsRead) {
  const { roots, moving, maxRadius } = read,
    ranks = [entry.rank, ...(entry.others ?? [])],
    drawn = ranks.filter((rank) => roots[rank] && !roots[rank].retired)
  if (drawn.some((rank) => !sameWorld(roots[rank].world.elements, entry.world))) return false
  if (!drawn.length) {
    takeOut(table, at, roots)
    return true
  }
  const before = ownerOf(entry),
    [rank, ...others] = drawn
  for (const rank of ranks) if (roots[rank]?.retired) idleRank(table.idle, rank, roots[rank])
  entry.root = roots[rank]
  entry.rank = rank
  entry.others = others.length ? others : undefined
  table.written.handed(at, before, ownerOf(entry))
  if (!updateObject(table, entry, at, rank, moving(rank), maxRadius)) takeOut(table, at, roots)
  return true
}

/** The placement `index` lists where `entry` stands, if any, is that one's: its roots are its roots too. */
function claim({ index }: Placing, entry: TrackedObject) {
  const same = placedAt(index, entry.field, entry.root, entry.world)
  if (same < 0 || index.placed[same] !== entry.field) return
  index.claimed[same] = 1
  const ranks = [firstRank(index, same), ...(otherRanks(index, same) ?? [])]
  const known = entry.others ?? []
  entry.others = [...known, ...ranks.filter((r) => r !== entry.rank && !known.includes(r))]
}

/** The placements held claim those `index` lists where they stand. */
function claimStanding(placing: Placing) {
  const { table, index } = placing
  const seen = new Set<MeshField>()
  for (let listed = 0; listed < index.count; listed++) {
    const field = index.placed[listed]!
    if (seen.has(field)) continue
    seen.add(field)
    const asset = table.assetOf.get(field)
    for (const entry of (asset !== undefined && table.ofAsset.get(asset)) || [])
      if (entry.field === field) claim(placing, entry)
  }
}

/** `claimStanding` of the roots that came alone: the only placements held that can stand where one whose field landed since does. */
export function claimCame(placing: Placing) {
  const { came, ofAsset } = placing.table
  for (const entry of came) if (ofAsset.get(entry.asset)?.has(entry)) claim(placing, entry)
}

/** The ranks of the idle roots that may place something now, and of those from `grownFrom` on,
 *  ascending: of the idle ones, those the writes `from` to `to`, less one, name, or every one where
 *  a write named none. */
export function rootsToPlace(
  { idle }: ObjectTable,
  roots: readonly TrackedRoot[],
  grownFrom: number,
  from: number,
  to: number,
  writtenRank: ((write: number) => number) | undefined,
) {
  const ranks: number[] = []
  const wake = (rank: number) => {
    if (!roots[rank] || roots[rank].left) idle.delete(rank)
    else if (!roots[rank].retired && idle.delete(rank)) ranks.push(rank)
  }
  if (idle.size && to !== from) {
    let named = !!writtenRank && to > from && to - from <= idle.size
    for (let write = from; named && write < to; write++) {
      const rank = writtenRank!(write)
      if (rank < 0) named = false
      else if (idle.has(rank)) wake(rank)
    }
    if (!named) idle.forEach(wake)
    ranks.sort((a, b) => a - b)
  }
  for (let rank = grownFrom; rank < roots.length; rank++)
    if (roots[rank].retired) idleRank(idle, rank, roots[rank])
    else ranks.push(rank)
  return ranks
}

/** Places the roots at `ranks`, those `poll` leaves standing told apart from those to add: what a
 *  whole read does of them. False where `poll` finds a whole read due. */
export function placeRoots(
  placing: Placing,
  read: RootsRead,
  ranks: readonly number[],
  poll: () => boolean,
) {
  const { index, listRoot, table } = placing
  if (!ranks.length) return poll()
  beginRead(index, read.roots)
  try {
    for (const rank of ranks) listRoot(read.roots[rank], rank)
    claimStanding(placing)
    if (!poll()) return false
    const held = table.objects.length
    for (let listed = 0; listed < index.count; listed++)
      if (!index.claimed[listed]) addListed(placing, listed, read, undefined)
    for (let at = held; at < table.objects.length; at++) table.came.push(table.objects[at])
    return true
  } finally {
    endRead(index)
  }
}
