import { LINE_DEPTH_LAYER, MAX_DEPTH_LAYER } from '../../../../sdk-core/src/lod/depthLayer.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'
import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { createSparseInts } from '../../geometry/cut/sparseInts.ts'
import type { FlatFaces } from './flatFaces.ts'
import {
  bucketOf,
  createPlacedFaces,
  GRID_LEVELS,
  tierOf,
  type PlacedFaces,
} from './placedFaces.ts'
import {
  createCoplanarQueue,
  grownWords,
  MARK_WORDS,
  nextLook,
  nextWalk,
  under,
  type CoplanarQueue,
  type RankWords,
} from './coplanarHeap.ts'

/** What the detector reads of a placement, by its rank, when it is placed, moved or ordered again. */
export interface CoplanarSource {
  /** The flat faces of its primitive; none for a placement the detector leaves out (no table: a compiled primitive, a blended
   *  or deformed surface, lines). */
  faces(rank: number): FlatFaces | undefined
  /** The side its material shows: 1 the front, -1 the back, 0 both. */
  shown(rank: number): number
  /** Its world, column-major. */
  world(rank: number): ArrayLike<number>
  /** Its object's `renderOrder`. */
  order(rank: number): number
  /** The keys it was placed with, read when it is looked at again (`placedSerial.ts`), into `out`:
   *  its serial, then the second key; false where it keeps its own — none read, `out` unwritten. */
  placed?(rank: number, out: Float64Array): boolean
  /** Whether it is drawn over the faces it lies on, by a layer of its own (lines, `LINE_DEPTH_LAYER`): it takes the deepest
   *  layer a face is drawn on, a placement's or a compiled primitive's own, which its own lifts it above (`layerOf`). */
  drawnOver(rank: number): boolean
}

/** The deepest layer a placement takes: the decode caps a cluster's layers at `MAX_DEPTH_LAYER`, and a line's own step
 *  (`LINE_DEPTH_LAYER`) is left free above it, so that a line lying on the deepest face still draws over it. */
export const DEEPEST_PLACED_LAYER = MAX_DEPTH_LAYER - LINE_DEPTH_LAYER

/** What a flush did: the deepest layer a placement holds now, how many wanted one deeper than
 *  `DEEPEST_PLACED_LAYER`, how many faces it walked (`neighbours`) and how many placements it laid
 *  out in order (`findLayer`) — none of either for placements whose faces are alone in their
 *  planes —, how many cells and tiers it probed and entries it met (`Detector.visits`), and the
 *  rest of its work, step by step (`RankWords.steps`): what the visits leave out. */
export type CoplanarFlush = {
  deepest: number
  clamped: number
  walked: number
  laid: number
  visited: number
  steps: number
}

/** Told of each placement whose layer changed. */
type Changed = (rank: number) => void

/** The entries of the placed faces: each its placement, the next of that placement's, its bucket's
 *  neighbours and number, the plane part of that number, its neighbours in its tier's list, and,
 *  for a tier's first entry, how many entries the tier holds. */
type ByEntry = {
  owner: Int32Array
  next: Int32Array
  before: Int32Array
  after: Int32Array
  key: Int32Array
  plane: Int32Array
  tierBefore: Int32Array
  tierAfter: Int32Array
  held: Int32Array
}

/** What the detector holds between calls. */
export interface Detector {
  readonly source: CoplanarSource
  readonly faces: PlacedFaces
  /** Bucket number (`bucketOf`) to its first entry plus one: the plane map. */
  readonly buckets: ReturnType<typeof createSparseInts>
  /** Plane part of a bucket number (`planeKeys`) to the entries lying in it: a face whose planes hold no other is alone. */
  readonly planes: ReturnType<typeof createSparseInts>
  /** Tier number (`tierOf`) to its first entry plus one: the entries of one plane at one grid
   *  level, listed, the first holding their count (`ByEntry.held`). */
  readonly tiers: ReturnType<typeof createSparseInts>
  /** How many entries each grid level holds. */
  readonly levelCount: Int32Array
  readonly ranks: RankWords
  entry: ByEntry
  readonly queue: CoplanarQueue
  serials: number
  /** The keys a placement's source gives when it is looked at again (`CoplanarSource.placed`). */
  read: Float64Array
  /** The placements to look at again at the next flush. */
  dirty: Int32Array
  dirtyCount: number
  /** One placement's neighbours (`neighbours`), the plane parts of the bucket numbers of one entry, and the cells it reaches. */
  found: Int32Array
  foundCount: number
  readonly keys: Uint32Array
  readonly cells: Float64Array
  /** The placements found above one looked at, where it stood (`settle`). */
  above: Int32Array
  /** How many placements hold each layer above 0: the deepest is the last counted. */
  readonly holding: Int32Array
  /** The placements drawn over the faces they lie on (`CoplanarSource.drawnOver`), and the layer they take: the deepest a
   *  face was drawn on at the last flush, a placement's or a compiled primitive's own. */
  overRanks: Int32Array
  overCount: number
  overLayer: number
  /** The buckets, tiers and plane counts probed and the entries met, counted over the detector's
   *  life: what a flush's looks spend (`FLUSH_COST`), and what its answer says it visited. */
  visits: number
  /** The faces the flush under way placed and walked, a walked one counted `WALKED_FACE`: what its
   *  looks spend in faces (`FLUSH_FACES`). */
  faceCost: number
  /** What the last flush did. */
  readonly done: CoplanarFlush
}

const fitEntry = (s: Detector, e: number) => {
  if (e < s.entry.owner.length) return
  const { owner, next, before, after, key, plane, tierBefore, tierAfter, held } = s.entry
  s.entry = {
    owner: grownWords(owner, e + 1),
    next: grownWords(next, e + 1),
    before: grownWords(before, e + 1),
    after: grownWords(after, e + 1),
    key: grownWords(key, e + 1),
    plane: grownWords(plane, e + 1),
    tierBefore: grownWords(tierBefore, e + 1),
    tierAfter: grownWords(tierAfter, e + 1),
    held: grownWords(held, e + 1),
  }
}

export const markDirty = (s: Detector, r: number) => {
  const { ranks } = s
  if (ranks.mark[MARK_WORDS * r + 3]) return
  ranks.mark[MARK_WORDS * r + 3] = 1
  s.dirty = grownWords(s.dirty, s.dirtyCount + 1)
  s.dirty[s.dirtyCount++] = r
}

/** Entry `g` met by entry `e` of placement `r`: its placement into `found`, once a walk (`stamp`), when it lies in one plane
 *  with `e`, shown the same way, and overlaps it. */
function meet(s: Detector, r: number, e: number, g: number, stamp: number) {
  const { ranks, faces } = s
  s.visits++
  const y = s.entry.owner[g]
  if (y === r || ranks.mark[MARK_WORDS * y + 2] === stamp) return
  if (!faces.coplanar(e, g) || !faces.overlap(e, g)) return
  ranks.mark[MARK_WORDS * y + 2] = stamp
  s.found = grownWords(s.found, s.foundCount + 1)
  s.found[s.foundCount++] = y
}

/** The plane parts of the bucket numbers of placed entry `e` into `keys`, and their count — 0 when no other entry lies in or
 *  near its plane: a probe of the plane counts a key, one for most faces. */
function shared(s: Detector, e: number) {
  const { keys, planes } = s
  const count = s.faces.planeKeys(e, keys)
  // Its own plane counts itself.
  let others = planes.get(keys[0]) - 1,
    k = 1
  for (; k < count && !others; k++) others += planes.get(keys[k])
  s.visits += k
  return others ? count : 0
}

/** The placements whose faces lie in one plane with a face of `r`, shown the same way, and overlap
 *  it: into `found`. A face alone in its planes (`shared`) is not walked. At each grid level
 *  holding entries, each tier of its planes (`tierOf`) is probed: one its plane holds none in
 *  costs that probe alone; one holding no more entries than the cells the face reaches at that
 *  level is walked along its list — a ground meeting the tiles on it —, another in the buckets of
 *  those cells (`inCells`) — a tile among ten thousand on that ground. */
export function neighbours(s: Detector, r: number) {
  const { ranks, entry, faces, keys, cells, tiers, levelCount } = s
  const stamp = nextWalk(ranks)
  s.foundCount = 0
  for (let e = ranks.head[r]; e >= 0; e = entry.next[e]) {
    const count = shared(s, e)
    if (!count) continue
    s.done.walked++
    for (let level = 0; level < GRID_LEVELS; level++) {
      if (!levelCount[level]) continue
      // The cells it reaches at that level, once a tier there holds entries.
      let reach = 0
      for (let k = 0; k < count; k++) {
        const first = tiers.get(tierOf(keys[k], level)) - 1
        s.visits++
        if (first < 0) continue
        reach ||= faces.reach(e, level, cells)
        if (entry.held[first] <= reach)
          for (let g = first; g >= 0; g = entry.tierAfter[g]) meet(s, r, e, g, stamp)
        else inCells(s, r, e, keys[k], level, stamp)
      }
    }
  }
}

/** The entries of plane `plane` at grid `level` met by entry `e` of `r` in the buckets of the cells
 *  it reaches there (`cells`). */
function inCells(s: Detector, r: number, e: number, plane: number, level: number, stamp: number) {
  const { cells, buckets, entry } = s
  for (let x = cells[0]; x <= cells[3]; x++)
    for (let y = cells[1]; y <= cells[4]; y++)
      for (let z = cells[2]; z <= cells[5]; z++) {
        s.visits++
        for (let g = buckets.get(bucketOf(plane, level, x, y, z)) - 1; g >= 0; g = entry.after[g])
          meet(s, r, e, g, stamp)
      }
}

/** The placements of `found` above `r` queued. */
const pushAbove = (s: Detector, r: number) => {
  for (let i = 0; i < s.foundCount; i++)
    if (under(s.ranks, r, s.found[i])) s.queue.push(s.ranks, s.found[i])
}

/** The faces of `r` out of the map, their buckets and their tiers. */
export function unplace(s: Detector, r: number) {
  const { entry, buckets, ranks, faces } = s
  for (let e = ranks.head[r]; e >= 0; e = entry.next[e]) {
    const before = entry.before[e],
      after = entry.after[e]
    // The bucket's first entry is held plus one: the last one out writes 0, which removes the bucket.
    if (before >= 0) entry.after[before] = after
    else {
      buckets.set(entry.key[e], after + 1)
      s.visits++
    }
    if (after >= 0) entry.before[after] = before
    s.planes.add(entry.plane[e], -1)
    const level = faces.level(e)
    leaveTier(s, e, tierOf(entry.plane[e], level))
    s.levelCount[level]--
    s.visits += 2
    faces.release(e)
    ranks.steps++
  }
  ranks.head[r] = -1
}

/** Entry `e` out of the list of its tier `tier`, whose count its first entry holds. */
function leaveTier(s: Detector, e: number, tier: number) {
  const { entry, tiers } = s
  const before = entry.tierBefore[e],
    after = entry.tierAfter[e]
  if (before >= 0) {
    entry.tierAfter[before] = after
    entry.held[tiers.get(tier) - 1]--
  } else {
    // Its next becomes the first: the last one out writes 0, which removes the tier.
    if (after >= 0) entry.held[after] = entry.held[e] - 1
    tiers.set(tier, after + 1)
  }
  if (after >= 0) entry.tierBefore[after] = before
}

/** Entry `e` of placement `r` into the bucket of its plane, level and cell, and first in its
 *  tier's list. */
function link(s: Detector, r: number, e: number) {
  fitEntry(s, e)
  const { entry, buckets, tiers, ranks, keys, cells } = s
  entry.owner[e] = r
  entry.next[e] = ranks.head[r]
  ranks.head[r] = e
  s.faces.planeKeys(e, keys)
  const level = s.faces.home(e, cells)
  const key = bucketOf(keys[0], level, cells[0], cells[1], cells[2])
  const first = buckets.get(key) - 1
  entry.key[e] = key
  entry.plane[e] = keys[0]
  s.planes.add(keys[0], 1)
  entry.before[e] = -1
  entry.after[e] = first
  if (first >= 0) entry.before[first] = e
  buckets.set(key, e + 1)
  const tier = tierOf(keys[0], level),
    head = tiers.get(tier) - 1
  entry.tierBefore[e] = -1
  entry.tierAfter[e] = head
  entry.held[e] = head >= 0 ? entry.held[head] + 1 : 1
  if (head >= 0) entry.tierBefore[head] = e
  tiers.set(tier, e + 1)
  s.levelCount[level]++
  s.visits += 5
}

/** The faces of `r` placed where it stands, as its material shows them — a two-sided face once each way —, into the map; how
 *  many. */
function place(s: Detector, r: number) {
  const table = s.source.faces(r)
  if (!table) return 0
  const shown = s.source.shown(r),
    world = s.source.world(r)
  let placed = 0
  for (let k = 0; k < table.count; k++)
    for (let sign = 1; sign >= -1; sign -= 2)
      if (shown === 0 || shown === sign) {
        link(s, r, s.faces.place(table, k, world, sign))
        s.ranks.steps++
        placed++
      }
  return placed
}

const setLayer = (s: Detector, r: number, layer: number, changed: Changed) => {
  const { ranks, holding } = s
  if (ranks.layer[r]) holding[ranks.layer[r]]--
  if (layer) holding[layer]++
  ranks.layer[r] = layer
  ranks.steps++
  changed(r)
}

/** What a look spends in faces (`FLUSH_FACES`): a face placed one, a face walked (`neighbours`)
 *  this many more. */
const WALKED_FACE = 4

/** Placement `r` looked at again: its faces placed again where it stands, with the order and the
 *  serial it takes as it is looked at, and its neighbours walked there. Those above it move only
 *  where it moved: one found above it where it stood (looked for when a placement was found above
 *  it since it was last looked at, `stampAbove`) and not where it stands, or the other way round,
 *  is queued; one above it at both keeps its layer unless this one's moves (`findLayer`). It is
 *  queued when it meets any, else on layer 0. What it cost: in visits, returned
 *  (`Detector.visits`), its walk counted again for its layout; in faces, added to the flush's
 *  (`Detector.faceCost`), those placed and, `WALKED_FACE` each, those walked where it stood and
 *  where it stands. */
function settle(s: Detector, r: number, changed: Changed) {
  const { ranks } = s
  const at = MARK_WORDS * r,
    start = s.visits,
    walkedBefore = s.done.walked
  ranks.mark[at + 3] = 0
  const seen = nextLook(ranks)
  const lost = ranks.mark[at + 5] ? stampAbove(s, r, seen) : 0
  unplace(s, r)
  const order = s.source.order(r)
  ranks.order[r] = Number.isFinite(order) ? order : 0
  if (ranks.nextSerial[r]) {
    ranks.serial[r] = ranks.nextSerial[r]
    ranks.after[r] = ranks.nextAfter[r]
    ranks.nextSerial[r] = 0
  } else if (s.source.placed?.(r, s.read)) {
    // Its keys read again at every look: a row taken by another object is what changes them.
    ranks.serial[r] = s.read[0]
    ranks.after[r] = s.read[1]
  }
  const placed = place(s, r)
  const walk = s.visits
  neighbours(s, r)
  const walked = s.visits - walk
  s.faceCost += Math.max(1, placed + WALKED_FACE * (s.done.walked - walkedBefore))
  ranks.mark[at + 5] = 0
  for (let i = 0; i < s.foundCount; i++) {
    const x = s.found[i]
    if (!under(ranks, r, x)) continue
    ranks.mark[at + 5] = 1
    // Above it where it stood and where it stands: its layer moves with this one's alone.
    if (ranks.mark[MARK_WORDS * x] === seen) ranks.mark[MARK_WORDS * x] = 0
    else s.queue.push(ranks, x)
  }
  for (let i = 0; i < lost; i++)
    if (ranks.mark[MARK_WORDS * s.above[i]] === seen) s.queue.push(ranks, s.above[i])
  const meets = s.foundCount > 0
  if (meets) s.queue.push(ranks, r)
  else if (ranks.layer[r]) setLayer(s, r, 0, changed)
  holdOver(s, r, changed)
  return s.visits - start + (meets ? walked : 0)
}

/** The placements above `r` where it stands, stamped `stamp` and listed in `above`; how many. */
function stampAbove(s: Detector, r: number, stamp: number) {
  const { ranks } = s
  neighbours(s, r)
  let count = 0
  for (let i = 0; i < s.foundCount; i++) {
    const x = s.found[i]
    if (!under(ranks, r, x)) continue
    ranks.mark[MARK_WORDS * x] = stamp
    s.above = grownWords(s.above, count + 1)
    s.above[count++] = x
  }
  return count
}

/** Placement `r` drawn over the faces it lies on, or no longer (`CoplanarSource.drawnOver`): listed or let go, and told
 *  changed, the layer it reads (`layerOf`) moving with it. A list of a few: a line let go is looked for in it. */
function holdOver(s: Detector, r: number, changed: Changed) {
  const over = s.source.drawnOver(r) ? 1 : 0
  if (s.ranks.over[r] === over) return
  s.ranks.over[r] = over
  if (over) {
    s.overRanks = grownWords(s.overRanks, s.overCount + 1)
    s.overRanks[s.overCount++] = r
  } else {
    s.ranks.steps += s.overCount
    s.overRanks[s.overRanks.indexOf(r)] = s.overRanks[--s.overCount]
  }
  s.ranks.steps++
  changed(r)
}

/** Placement `r`'s layer: the one found for it, or for a placement drawn over the faces it lies on, the deepest a face is drawn
 *  on — its own layer (`LINE_DEPTH_LAYER`) lifts it above every face, whichever it lies on. */
const layerOf = (s: Detector, r: number) =>
  r >= s.ranks.layer.length ? 0 : s.ranks.over[r] ? s.overLayer : s.ranks.layer[r]

/** The layer of `r` found from those under it; those above it queued when it moves. */
function findLayer(s: Detector, r: number, changed: Changed, out: CoplanarFlush) {
  const { ranks } = s
  out.laid++
  neighbours(s, r)
  let below = -1
  for (let i = 0; i < s.foundCount; i++) {
    const x = s.found[i]
    if (!under(ranks, x, r)) continue
    below = Math.max(below, ranks.layer[x])
    // Found under `r`: when it is looked at again, those above it are looked for.
    ranks.mark[MARK_WORDS * x + 5] = 1
  }
  let layer = below + 1
  if (layer > DEEPEST_PLACED_LAYER) {
    out.clamped++
    layer = DEEPEST_PLACED_LAYER
  }
  if (layer === ranks.layer[r]) return
  setLayer(s, r, layer, changed)
  pushAbove(s, r)
}

/** @internal What a flush's looks spend in visits before it may stop: the cells, tiers and plane
 *  counts they probe and the entries they meet (`Detector.visits`), each look charged what it
 *  visits, and its layout's walk again when it meets any. A flush looks at the marked placements —
 *  those at rest first, then those moving, each kind oldest marked first — until it has spent both
 *  this and `FLUSH_FACES`, one placement at least: never fewer placements than their faces alone
 *  allow, more where they visit little; the others wait for the next flushes. What it bounds: the
 *  looks stop at the first that leaves both spent, so their visits stay within this and one
 *  placement's more where the faces run out first. What it does not bound: where the visits run
 *  out first, the looks go on to `FLUSH_FACES` whatever they visit — a ground under ten thousand
 *  tiles is one face —; and the layouts a look's change carries to the placements above it
 *  (`findLayer`) are all done within the same flush, whatever they visit — a ground ordered over
 *  ten thousand tiles lays each one out again —: a layer left stale over a changed one would lie at
 *  its depth, and the two would fight. The layers do not hang on which flush looks at a placement:
 *  every order of arrival gives the same.
 *  @internal */
export const FLUSH_COST = 8192

/** What a flush's looks spend in faces before it may stop (`WALKED_FACE`, `FLUSH_COST`). */
const FLUSH_FACES = 768

/** Whether a flush whose looks spent `spent` visits looks at one more placement: until both its
 *  budgets are spent (`FLUSH_COST`). */
const lookMore = (s: Detector, spent: number) => spent < FLUSH_COST || s.faceCost < FLUSH_FACES

/** The marked placements looked at again until `FLUSH_COST` and `FLUSH_FACES` are both spent —
 *  those that kept their pose since the flush before first, a pile come to rest taking its layers
 *  before the bodies still in flight, then those moving, each kind oldest marked first —, then the
 *  layers of those they reach found in order, all of them: what it did, in the detector's one
 *  answer (`done`), read before the next flush. `compiled` is the deepest layer a face the
 *  detector lays out none of is drawn on, a compiled primitive's own stack (`sessionCoplanar.ts`):
 *  the placements drawn over the faces reach over it too. */
function flush(s: Detector, changed: Changed, compiled: number): CoplanarFlush {
  const out = s.done
  out.deepest = out.clamped = out.walked = out.laid = out.visited = out.steps = 0
  s.faceCost = 0
  if (!s.dirtyCount) return out
  const { ranks, dirty } = s
  const now = s.queue.flush,
    start = s.visits,
    stepsBefore = ranks.steps
  let spent = 0,
    kept = 0
  ranks.steps += s.dirtyCount
  for (let i = 0; i < s.dirtyCount; i++) {
    const r = dirty[i]
    if (lookMore(s, spent) && ranks.mark[MARK_WORDS * r + 4] !== now)
      spent += settle(s, r, changed) || 1
    else dirty[kept++] = r
  }
  let looked = 0
  for (; looked < kept && lookMore(s, spent); looked++)
    spent += settle(s, dirty[looked], changed) || 1
  dirty.copyWithin(0, looked, kept)
  s.dirtyCount = kept - looked
  // Every order looked at is final now: the queued placements go to the heap, and come out lowest first.
  s.queue.open(s.ranks)
  for (let r = s.queue.pop(s.ranks); r >= 0; r = s.queue.pop(s.ranks)) findLayer(s, r, changed, out)
  s.queue.close()
  out.visited = s.visits - start
  for (let layer = DEEPEST_PLACED_LAYER; layer > 0 && !out.deepest; layer--) {
    ranks.steps++
    if (s.holding[layer] > 0) out.deepest = layer
  }
  // The placements drawn over the faces take the deepest layer a face is drawn on, placed or compiled, their own step left
  // free above it: each told when it moves.
  const over = clamp(out.deepest, compiled, DEEPEST_PLACED_LAYER)
  if (over !== s.overLayer) {
    s.overLayer = over
    for (let i = 0; i < s.overCount; i++) changed(s.overRanks[i])
    ranks.steps += s.overCount
  }
  out.steps = ranks.steps - stepsBefore
  return out
}

/**
 * THE COPLANAR LAYERS OF THE PLACEMENTS: where two placed objects have a flat face in one plane, shown the same way, and those
 * faces overlap (`placedFaces.ts`), the image would show one or the other pixel by pixel, a pattern every move changes. The
 * detector lifts the one that shows by a coplanar layer — 16 last-bit units of depth a layer on every raster, the rule the
 * compiler's layers follow (`../../../../sdk-core/src/lod/depthLayer.ts`). A placement's layer is the longest chain of
 * overlapping placements under it, ordered by `renderOrder`, then by the serial it took when placed (the later placed shows):
 * two equal orders, the later placed is one layer up; a poster on a wall holding another, two up; a wall holding many posters
 * that do not overlap each other lifts each of them one. A placement that overlaps nothing stays on layer 0. The layers are a
 * function of the placements' faces, orders and serials alone: every order of arrival gives the same. A serial tells apart
 * the objects placed, a second key the meshes of a loaded model and the instances of one mesh (`placedSerial.ts`); the
 * roots of one mesh — its primitives — share both, and are told apart by their rank. A placement drawn over
 * the faces it lies on by a layer of its own — a line, a guide — takes the deepest layer a face is drawn on, a placement's or
 * the one the compiler stacked a primitive's own surfaces to (a decal compiled onto a face), so that its own shows it over
 * every face, layered or not (`CoplanarSource.drawnOver`).
 *
 * Run when a placement is placed, moved, shown, hidden or ordered again (`place`, `move`, then
 * `flush`), never per image: a placement's neighbours are the entries of its planes' tiers, each
 * walked along its list or in the buckets of the cells its faces reach, whichever holds fewer, a
 * tier its plane holds none in costing one probe (`neighbours`, `placedFaces.ts`): ten thousand
 * crates on one floor cost a crate's moves its own cells, and the fine grids a curved surface's
 * facets fill cost a face whose plane holds nothing there a probe each. Its work is what it visits
 * (`Detector.visits`) and the placements whose layer it moves, laid out within the flush that
 * looks at it, whatever they visit (`FLUSH_COST`): one above it before and after a move keeps its
 * layer unless this one's moves. A face alone in its plane — a crate tumbling in
 * the air — costs one probe of the plane counts, no walk and no layout; a placement whose faces
 * meet none is not laid out. A placement's order and serial change as it is looked at, with its
 * faces. Nothing allocates once its tables hold the placements. A layer past
 * `DEEPEST_PLACED_LAYER` is held there, and counted (`CoplanarFlush.clamped`): a line's own step
 * stays free above it.
 */
export function createCoplanarLayers(source: CoplanarSource) {
  const s = detectorOf(source)
  const fit = (r: number) => fitRanks(s.ranks, r)
  return joined({
    /** Placement `r` placed, or seated on another object: it takes `serial` and the second key
     *  `after` when it is next looked at — the order it was placed in (`placedSerial.ts`) —, by
     *  default the next of the detector's, above every placement before it. */
    place(r: number, serial = ++s.serials, after = 0) {
      fit(r)
      s.ranks.nextSerial[r] = serial
      s.ranks.nextAfter[r] = after
      s.ranks.mark[MARK_WORDS * r + 4] = s.queue.flush
      markDirty(s, r)
    },
    /** Placement `r` moved, shown or hidden — a hidden one has no faces (`CoplanarSource.faces`): its layer falls to 0, those
     *  above it come down —, its object's `renderOrder` changed, or its row was taken by another object: looked at again at
     *  the next flush, the keys it was placed with read then (`CoplanarSource.placed`). */
    move(r: number) {
      fit(r)
      if (!s.ranks.serial[r] && !s.ranks.nextSerial[r]) return
      s.ranks.mark[MARK_WORDS * r + 4] = s.queue.flush
      markDirty(s, r)
    },
    /** Whether a placement waits to be looked at. */
    get pending() {
      return s.dirtyCount > 0
    },
    /** The placements marked looked at again, and those their change moves; `changed` told of each whose layer changed;
     *  `compiled`, the deepest layer a compiled primitive's own clusters are drawn on (`flush`). */
    flush: (changed: Changed, compiled = 0) => flush(s, changed, compiled),
    /** Placement `r`'s layer (`layerOf`). */
    layerOf: (r: number) => layerOf(s, r),
    /** The deepest layer a placement holds as the last flush left it: the one the placements drawn over the faces take, a
     *  face's under them, placed or compiled. */
    get deepest() {
      return s.overLayer
    },
    /** What it holds, which a compaction of the ranks renumbers in place (`coplanarRanks.ts`). */
    detector: s,
  })
}

/** A detector over `source` holding no placement. */
function detectorOf(source: CoplanarSource): Detector {
  return {
    source,
    faces: createPlacedFaces(),
    buckets: createSparseInts(),
    planes: createSparseInts(),
    tiers: createSparseInts(),
    levelCount: new Int32Array(GRID_LEVELS),
    ranks: {
      serial: new Float64Array(0),
      nextSerial: new Float64Array(0),
      after: new Float64Array(0),
      nextAfter: new Float64Array(0),
      order: new Float64Array(0),
      layer: new Uint8Array(0),
      over: new Uint8Array(0),
      head: new Int32Array(0),
      mark: new Uint32Array(0),
      look: 0,
      walk: 0,
      steps: 0,
    },
    entry: {
      owner: new Int32Array(0),
      next: new Int32Array(0),
      before: new Int32Array(0),
      after: new Int32Array(0),
      key: new Int32Array(0),
      plane: new Int32Array(0),
      tierBefore: new Int32Array(0),
      tierAfter: new Int32Array(0),
      held: new Int32Array(0),
    },
    queue: createCoplanarQueue(),
    serials: 0,
    read: new Float64Array(2),
    dirty: new Int32Array(8),
    dirtyCount: 0,
    found: new Int32Array(8),
    foundCount: 0,
    keys: new Uint32Array(16),
    cells: new Float64Array(6),
    above: new Int32Array(8),
    holding: new Int32Array(DEEPEST_PLACED_LAYER + 1),
    overRanks: new Int32Array(8),
    overCount: 0,
    overLayer: 0,
    visits: 0,
    faceCost: 0,
    done: { deepest: 0, clamped: 0, walked: 0, laid: 0, visited: 0, steps: 0 },
  }
}

/** The words by rank grown to hold rank `r`. */
function fitRanks(ranks: RankWords, r: number) {
  if (r < ranks.serial.length) return
  ranks.serial = grownWords(ranks.serial, r + 1)
  ranks.nextSerial = grownWords(ranks.nextSerial, r + 1)
  ranks.after = grownWords(ranks.after, r + 1)
  ranks.nextAfter = grownWords(ranks.nextAfter, r + 1)
  ranks.order = grownWords(ranks.order, r + 1)
  ranks.layer = grownWords(ranks.layer, r + 1)
  ranks.over = grownWords(ranks.over, r + 1)
  ranks.head = grownWords(ranks.head, r + 1, -1)
  ranks.mark = grownWords(ranks.mark, MARK_WORDS * (r + 1))
}

export type CoplanarLayers = ReturnType<typeof createCoplanarLayers>
