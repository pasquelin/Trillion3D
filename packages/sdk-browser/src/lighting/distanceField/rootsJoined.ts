import type { MeshField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import {
  addObject,
  measure,
  ownerOf,
  ownersOf,
  removeObject,
  emitsOf,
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
  removeObject(table, at, roots)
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
    const just = landed === true || !!landed?.has(roots[rank]),
      at = table.objects.length
    addObject(table, rank, roots[rank], field, box, moving(rank), just, others, roots)
    if (others) table.written.handed(at, [], ownersOf(table.objects[at], roots))
    return
  }
  idleRank(table.idle, rank, roots[rank])
  others?.forEach((other) => idleRank(table.idle, other, roots[other]))
}

/** `entry`, object `at`, is placed by the root at `rank`, those at `others` with it. */
function placedBy(
  table: ObjectTable,
  entry: TrackedObject,
  at: number,
  roots: readonly TrackedRoot[],
  rank: number,
  others: readonly number[],
) {
  const before = ownersOf(entry, roots)
  entry.root = roots[rank]
  entry.rank = rank
  entry.others = others.length ? others : undefined
  table.written.handed(at, before, ownersOf(entry, roots))
}

/** The others that place `entry`, object `at`, and are drawn elsewhere than its root is no longer do: each is to be placed
 *  where it stands (`ObjectTable.strayed`). */
export function shed(table: ObjectTable, entry: TrackedObject, at: number, { roots }: RootsRead) {
  const { others } = entry,
    { elements } = roots[entry.rank].world
  if (!others) return
  const stays = (rank: number) =>
    !roots[rank] || !!roots[rank].retired || sameWorld(roots[rank].world.elements, elements)
  if (others.every(stays)) return
  for (const rank of others) if (!stays(rank)) table.strayed.add(rank)
  placedBy(table, entry, at, roots, entry.rank, others.filter(stays))
}

/** `entry`, object `at`, whose root is retired: placed by another root drawn where it stands, else taken out. Those drawn
 *  elsewhere since are to be placed there (`ObjectTable.strayed`). */
export function handOver(table: ObjectTable, entry: TrackedObject, at: number, read: RootsRead) {
  const { roots, moving, maxRadius } = read,
    ranks = [entry.rank, ...(entry.others ?? [])],
    drawn = ranks.filter((rank) => roots[rank] && !roots[rank].retired).sort((a, b) => a - b),
    [rank, ...others] = drawn.filter((r) => sameWorld(roots[r].world.elements, entry.world)),
    standing = new Set(others)
  if (rank === undefined) takeOut(table, at, roots)
  else {
    for (const r of ranks) if (roots[r]?.retired) idleRank(table.idle, r, roots[r])
    placedBy(table, entry, at, roots, rank, others)
    if (!updateObject(table, entry, at, rank, moving(rank), maxRadius, roots))
      takeOut(table, at, roots)
  }
  for (const r of drawn)
    if (r !== rank && !standing.has(r)) {
      table.idle.delete(r)
      table.strayed.add(r)
    }
}

/** The placement `index` lists where `entry` stands, if any, is that one's: its roots are its roots too, the first of them drawn
 *  placing it, as a whole read would have it. One whose root moved since stands there no more: it claims none until it was
 *  polled. */
function claim({ table, index }: Placing, entry: TrackedObject, read: RootsRead) {
  const { roots, moving, maxRadius } = read,
    root = roots[entry.rank]
  if (!root?.retired && !sameWorld(entry.root.world.elements, entry.world)) return
  const same = placedAt(index, entry.field, entry.root, entry.world)
  if (same < 0 || index.placed[same] !== entry.field) return
  index.claimed[same] = 1
  const held = [entry.rank, ...(entry.others ?? [])],
    known = new Set(held),
    joined = [firstRank(index, same), ...(otherRanks(index, same) ?? [])].filter(
      (rank) => !known.has(rank),
    )
  if (!joined.length) return
  const item = table.written.itemOf(ownerOf(entry), (at) => table.objects[at] === entry),
    at = item < 0 ? table.objects.indexOf(entry) : item,
    ranks = [...held, ...joined].sort((a, b) => a - b),
    // Where its root is retired, the poll that follows hands it over (`handOver`).
    lead = root?.retired ? entry.rank : ranks.find((rank) => roots[rank] && !roots[rank].retired)!
  const kept = lead === entry.rank
  placedBy(
    table,
    entry,
    at,
    roots,
    lead,
    ranks.filter((rank) => rank !== lead),
  )
  // One it is read from now may give light where none of them did.
  const level = kept && emitsOf(entry.root, entry.others, roots) === entry.emits
  if (!level && !updateObject(table, entry, at, lead, moving(lead), maxRadius, roots))
    takeOut(table, at, roots)
}

/** The placements held that may stand where one `index` lists does, before their poll or after it: those of its field whose
 *  world, or whose root's now, has the first coordinate of its place — of the thousands of copies of a mesh, a few to compare. */
function standingBy({ table, index }: Placing, { roots }: RootsRead) {
  const { assetOf, ofAsset } = table,
    placesOf = new Map<MeshField, Set<number>>(),
    near: TrackedObject[] = []
  for (let listed = 0; listed < index.count; listed++) {
    const field = index.placed[listed]!,
      along = +roots[firstRank(index, listed)].world.elements[12]
    placesOf.set(field, (placesOf.get(field) ?? new Set()).add(along))
  }
  for (const [field, places] of placesOf) {
    const asset = assetOf.get(field)
    for (const entry of (asset !== undefined && ofAsset.get(asset)) || [])
      if (
        entry.field === field &&
        (places.has(entry.world[12]) || places.has(+entry.root.world.elements[12]))
      )
        near.push(entry)
  }
  return near
}

/** Those of `entries` still held claim the placements `index` lists where they stand (`claim`). */
function claimBy(placing: Placing, entries: readonly TrackedObject[], read: RootsRead) {
  const { ofAsset } = placing.table
  for (const entry of entries) if (ofAsset.get(entry.asset)?.has(entry)) claim(placing, entry, read)
}

/** The placements of the roots that came claim those `index` lists: the only ones held that can stand where one whose field
 *  landed since does. */
export const claimCame = (placing: Placing, read: RootsRead) =>
  claimBy(placing, placing.table.came, read)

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
    const near = standingBy(placing, read)
    claimBy(placing, near, read)
    if (!poll()) return false
    // Those the poll moved claim where they stand now.
    claimBy(placing, near, read)
    const held = table.objects.length
    for (let listed = 0; listed < index.count; listed++)
      if (!index.claimed[listed]) addListed(placing, listed, read, undefined)
    for (let at = held; at < table.objects.length; at++) table.came.push(table.objects[at])
    return true
  } finally {
    endRead(index)
  }
}
