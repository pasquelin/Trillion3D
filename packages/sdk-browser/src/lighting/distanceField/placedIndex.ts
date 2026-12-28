import type { MeshField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import { halfLoadSlots } from '../../../../math/src/scalar/integers.ts'
import { resized } from '../../../../math/src/sequence/resized.ts'
import type { TrackedRoot } from './objectTable.ts'

/**
 * THE PLACEMENTS A WHOLE READ OF THE ROOTS WANTS, told apart by what they place and where, no key
 * spelled: the distance fields' (`objectTracker.ts`) and the surface atlas's
 * (`../surfaceAtlas/placements.ts`). Two roots want one placement where they place the same
 * thing — the same mesh and tile, in an instance of the world DAG the same instance too — at the
 * same world, each of its sixteen numbers spelled alike in decimal: `-0` is `0`, a `NaN` is a
 * `NaN`, and a number missing matches a number missing alone. A read lists the placements in the
 * order it meets their first roots, the others linked behind; a placement held claims the one it
 * stands for, found by the same numbers at the world it last took. Kept in typed arrays and hashed
 * into buckets, a read makes nothing once the index has held as many; as it ends, it empties the
 * buckets it wrote and lets go of what it read, so its work follows the roots it reads, never the
 * most the index held.
 */

/** What a placement places: a compiled mesh's field (one of its tiles) or imprints, or an HLOD
 *  cell's. */
export type Placed = Pick<MeshField, 'mesh' | 'hlodCell'> & { readonly tile?: number }

/** A number and its two words, hashed. */
type Words = { readonly bits: Float64Array; readonly words: Uint32Array }
export function wordsOfDoubles(): Words {
  const bits = new Float64Array(1)
  return { bits, words: new Uint32Array(bits.buffer) }
}

/** No roots: what an index names between two reads. */
const NO_ROOTS: readonly never[] = []

/** The multipliers of the hash, odd: each word of a number, then the finish. */
const LOW = 0x9e3779b1,
  HIGH = 0x85ebca6b,
  FINISH = 0xc2b2ae35
/** What a `NaN` and a number missing are hashed as; what an HLOD cell's placement starts from. */
const NOT_A_NUMBER = 0x7ff80000,
  IN_INSTANCE = 0x68

/** The placements a read of a list of roots of kind `R` wants of things of kind `P`. Data fields
 *  kept up to date, never an accessor. */
export function createPlacedIndex<P extends Placed, R extends TrackedRoot>() {
  return {
    /** How many placements the read lists. */
    count: 0,
    /** By placement listed: what it places, its hash, the next placement of its bucket (-1 past
     *  the last), its first and last links, whether a placement held claimed it. */
    placed: [] as (P | undefined)[],
    hashes: new Int32Array(0),
    chained: new Int32Array(0),
    first: new Int32Array(0),
    last: new Int32Array(0),
    claimed: new Uint8Array(0),
    /** By link — one for each thing each root read places —: its root's rank, and the next link of
     *  its placement, -1 past the last. */
    ranks: new Int32Array(0),
    next: new Int32Array(0),
    linked: 0,
    /** The first placement of each bucket, -1 for none: a power of two of them. */
    buckets: new Int32Array(0),
    /** The roots read. */
    roots: NO_ROOTS as readonly R[],
    ...wordsOfDoubles(),
  }
}

export type PlacedIndex<P extends Placed, R extends TrackedRoot> = ReturnType<
  typeof createPlacedIndex<P, R>
>

/** `hash` with number `x` mixed in: every `NaN` alike, a number missing with them, `-0` as `0`. */
export function mixed(at: Words, hash: number, x: number) {
  if (typeof x !== 'number' || x !== x) return Math.imul(hash ^ NOT_A_NUMBER, LOW)
  at.bits[0] = x === 0 ? 0 : x
  return Math.imul(Math.imul(hash ^ at.words[0], LOW) ^ at.words[1], HIGH)
}

/** The hash of `placed` placed by `root` at `world`: one for all the placements `samePlaced` holds
 *  the same. */
export function hashOf(at: Words, placed: Placed, root: TrackedRoot, world: ArrayLike<number>) {
  let hash = placed.hlodCell ? mixed(at, IN_INSTANCE, root.instance ?? 0) : 0
  hash = mixed(at, hash, placed.mesh)
  hash = mixed(at, hash, placed.tile ?? 0)
  for (let k = 0; k < 16; k++) hash = mixed(at, hash, world[k])
  hash = Math.imul(hash ^ (hash >>> 16), HIGH)
  hash = Math.imul(hash ^ (hash >>> 13), FINISH)
  return hash ^ (hash >>> 16)
}

/** Whether two numbers spell alike in decimal: equal, `-0` as `0`, or both `NaN`. */
const same = (a: number, b: number) => a === b || (a !== a && b !== b)

/** Whether two worlds spell alike, number by number. */
export function sameWorld(a: ArrayLike<number>, b: ArrayLike<number>) {
  for (let k = 0; k < 16; k++) if (!same(a[k], b[k])) return false
  return true
}

/** Whether `a` placed by `aRoot` at `aWorld` is `b` placed by `bRoot` at `bWorld` (see the
 *  module's note). */
export function samePlaced(
  a: Placed,
  aRoot: TrackedRoot,
  aWorld: ArrayLike<number>,
  b: Placed,
  bRoot: TrackedRoot,
  bWorld: ArrayLike<number>,
) {
  if (!a.hlodCell !== !b.hlodCell) return false
  if (a.hlodCell && !same(aRoot.instance ?? 0, bRoot.instance ?? 0)) return false
  if (!same(a.mesh, b.mesh) || !same(a.tile ?? 0, b.tile ?? 0)) return false
  return sameWorld(aWorld, bWorld)
}

/** The placement listed, of hash `hash`, that is `placed` placed by `root` at `world`; -1 none. */
function lookup<P extends Placed, R extends TrackedRoot>(
  index: PlacedIndex<P, R>,
  hash: number,
  placed: Placed,
  root: TrackedRoot,
  world: ArrayLike<number>,
) {
  const { buckets, hashes, chained, ranks, first, roots } = index
  for (let at = buckets[hash & (buckets.length - 1)]; at >= 0; at = chained[at]) {
    if (hashes[at] !== hash) continue
    const by = roots[ranks[first[at]]]
    if (samePlaced(index.placed[at]!, by, by.world.elements, placed, root, world)) return at
  }
  return -1
}

/** Placement `at` put in its bucket. */
function bucketed<P extends Placed, R extends TrackedRoot>(index: PlacedIndex<P, R>, at: number) {
  const bucket = index.hashes[at] & (index.buckets.length - 1)
  index.chained[at] = index.buckets[bucket]
  index.buckets[bucket] = at
}

/** A read of `roots` begun, the last one ended (`endRead`): nothing listed, every bucket empty,
 *  buckets for as many placements as roots at least. */
export function beginRead<P extends Placed, R extends TrackedRoot>(
  index: PlacedIndex<P, R>,
  roots: readonly R[],
) {
  index.roots = roots
  index.count = 0
  index.linked = 0
  const slots = halfLoadSlots(roots.length)
  if (index.buckets.length < slots) index.buckets = new Int32Array(slots).fill(-1)
}

/** Root `rank` of the read, placing `placed` at its world, listed: linked behind the placement
 *  listed that places the same at the same world, else a placement of its own, the last. */
export function listPlaced<P extends Placed, R extends TrackedRoot>(
  index: PlacedIndex<P, R>,
  rank: number,
  placed: P,
) {
  const root = index.roots[rank]
  const world = root.world.elements
  const hash = hashOf(index, placed, root, world)
  const found = lookup(index, hash, placed, root, world)
  const link = index.linked++
  index.ranks = resized(index.ranks, link + 1)
  index.next = resized(index.next, link + 1)
  index.ranks[link] = rank
  index.next[link] = -1
  if (found >= 0) {
    index.next[index.last[found]] = link
    index.last[found] = link
    return
  }
  const at = index.count++
  if (2 * index.count > index.buckets.length) {
    index.buckets = new Int32Array(2 * index.buckets.length).fill(-1)
    for (let listed = 0; listed < at; listed++) bucketed(index, listed)
  }
  index.hashes = resized(index.hashes, at + 1)
  index.chained = resized(index.chained, at + 1)
  index.first = resized(index.first, at + 1)
  index.last = resized(index.last, at + 1)
  index.claimed = resized(index.claimed, at + 1)
  index.placed[at] = placed
  index.hashes[at] = hash
  index.first[at] = link
  index.last[at] = link
  index.claimed[at] = 0
  bucketed(index, at)
}

/** The placement listed that a placement held of `placed`, which `root` placed at `world`, stands
 *  for, unless one claimed it already: -1 for none. */
export function placedAt<P extends Placed, R extends TrackedRoot>(
  index: PlacedIndex<P, R>,
  placed: Placed,
  root: TrackedRoot,
  world: ArrayLike<number>,
) {
  const at = lookup(index, hashOf(index, placed, root, world), placed, root, world)
  return at >= 0 && !index.claimed[at] ? at : -1
}

/** The rank of the first root of placement `at`. */
export const firstRank = <P extends Placed, R extends TrackedRoot>(
  index: PlacedIndex<P, R>,
  at: number,
) => index.ranks[index.first[at]]

/** The roots of placement `at`, in the read's order: `held` itself where it lists them, else a list
 *  of its own. */
export function rootsOfPlaced<P extends Placed, R extends TrackedRoot>(
  index: PlacedIndex<P, R>,
  at: number,
  held: readonly R[],
): readonly R[] {
  const { ranks, next, roots } = index
  let link = index.first[at],
    k = 0
  for (; link >= 0 && k < held.length && roots[ranks[link]] === held[k]; link = next[link]) k++
  if (link < 0 && k === held.length) return held
  const made: R[] = []
  for (link = index.first[at]; link >= 0; link = next[link]) made.push(roots[ranks[link]])
  return made
}

/** The ranks of the roots of placement `at` past its first, in the read's order: `held` itself where
 *  it lists them, else a list of its own, none where the first is alone. */
export function otherRanks<P extends Placed, R extends TrackedRoot>(
  { first, ranks, next }: PlacedIndex<P, R>,
  at: number,
  held?: readonly number[],
): readonly number[] | undefined {
  const second = next[first[at]]
  let link = second,
    k = 0
  if (held) for (; link >= 0 && ranks[link] === held[k]; link = next[link]) k++
  if (link < 0 && k === (held?.length ?? 0)) return held
  const made: number[] = []
  for (link = second; link >= 0; link = next[link]) made.push(ranks[link])
  return made.length ? made : undefined
}

/** The read ended: the buckets its placements were put in emptied, every one then empty for the
 *  next read, and the index lets go of what it read. */
export function endRead<P extends Placed, R extends TrackedRoot>(index: PlacedIndex<P, R>) {
  const { buckets, hashes } = index
  const mask = buckets.length - 1
  for (let at = 0; at < index.count; at++) buckets[hashes[at] & mask] = -1
  index.placed.fill(undefined, 0, index.count)
  index.count = 0
  index.roots = NO_ROOTS
}
