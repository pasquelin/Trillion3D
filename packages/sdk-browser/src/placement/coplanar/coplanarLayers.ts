import { LINE_DEPTH_LAYER, MAX_DEPTH_LAYER } from '../../../../sdk-core/src/lod/depthLayer.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'
import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { createSparseInts } from '../../geometry/cut/sparseInts.ts'
import type { FlatFaces } from './flatFaces.ts'
import { bucketOf, createPlacedFaces, GRID_LEVELS, type PlacedFaces } from './placedFaces.ts'
import {
  createCoplanarQueue,
  grownWords,
  MARK_WORDS,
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
  /** Whether it is drawn over the faces it lies on, by a layer of its own (lines, `LINE_DEPTH_LAYER`): it takes the deepest
   *  layer a face is drawn on, a placement's or a compiled primitive's own, which its own lifts it above (`layerOf`). */
  drawnOver(rank: number): boolean
}

/** The deepest layer a placement takes: the decode caps a cluster's layers at `MAX_DEPTH_LAYER`, and a line's own step
 *  (`LINE_DEPTH_LAYER`) is left free above it, so that a line lying on the deepest face still draws over it. */
export const DEEPEST_PLACED_LAYER = MAX_DEPTH_LAYER - LINE_DEPTH_LAYER

/** What a flush did: the deepest layer a placement holds now, how many wanted one deeper than `DEEPEST_PLACED_LAYER`, how
 *  many faces it walked (`neighbours`) and how many placements it laid out in order (`findLayer`) — none of either for
 *  placements whose faces are alone in their planes. */
export type CoplanarFlush = { deepest: number; clamped: number; walked: number; laid: number }

/** Told of each placement whose layer changed. */
type Changed = (rank: number) => void

/** The entries of the placed faces: each its placement, the next of that placement's, its bucket's neighbours and number, the
 *  plane part of that number, and its neighbours in its grid level's list. */
type ByEntry = {
  owner: Int32Array
  next: Int32Array
  before: Int32Array
  after: Int32Array
  key: Int32Array
  plane: Int32Array
  levelBefore: Int32Array
  levelAfter: Int32Array
}

/** What the detector holds between calls. */
export interface Detector {
  readonly source: CoplanarSource
  readonly faces: PlacedFaces
  /** Bucket number (`bucketOf`) to its first entry plus one: the plane map. */
  readonly buckets: ReturnType<typeof createSparseInts>
  /** Plane part of a bucket number (`planeKeys`) to the entries lying in it: a face whose planes hold no other is alone. */
  readonly planes: ReturnType<typeof createSparseInts>
  /** Each grid level's first entry, and how many entries it holds. */
  readonly levelHead: Int32Array
  readonly levelCount: Int32Array
  readonly ranks: RankWords
  entry: ByEntry
  readonly queue: CoplanarQueue
  serials: number
  /** The placements to look at again at the next flush. */
  dirty: Int32Array
  dirtyCount: number
  /** One placement's neighbours (`neighbours`), the plane parts of the bucket numbers of one entry, and the cells it reaches. */
  found: Int32Array
  foundCount: number
  readonly keys: Uint32Array
  readonly cells: Float64Array
  /** How many placements hold each layer above 0: the deepest is the last counted. */
  readonly holding: Int32Array
  /** The placements drawn over the faces they lie on (`CoplanarSource.drawnOver`), and the layer they take: the deepest a
   *  face was drawn on at the last flush, a placement's or a compiled primitive's own. */
  overRanks: Int32Array
  overCount: number
  overLayer: number
  /** What the last flush did. */
  readonly done: CoplanarFlush
}

const fitEntry = (s: Detector, e: number) => {
  if (e < s.entry.owner.length) return
  const { owner, next, before, after, key, plane, levelBefore, levelAfter } = s.entry
  s.entry = {
    owner: grownWords(owner, e + 1),
    next: grownWords(next, e + 1),
    before: grownWords(before, e + 1),
    after: grownWords(after, e + 1),
    key: grownWords(key, e + 1),
    plane: grownWords(plane, e + 1),
    levelBefore: grownWords(levelBefore, e + 1),
    levelAfter: grownWords(levelAfter, e + 1),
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
  let others = planes.get(keys[0]) - 1
  for (let k = 1; k < count && !others; k++) others += planes.get(keys[k])
  return others ? count : 0
}

/** How many faces of `r` share a plane with another entry (`shared`). */
function crowded(s: Detector, r: number) {
  let count = 0
  for (let e = s.ranks.head[r]; e >= 0; e = s.entry.next[e]) if (shared(s, e)) count++
  return count
}

/** The placements whose faces lie in one plane with a face of `r`, shown the same way, and overlap it: into `found`; how many
 *  faces of `r` were walked. A face alone in its planes (`shared`) is not. Each grid level holding entries is looked in, in the
 *  buckets of the cells a face of `r` reaches — or, where those cells outnumber the level's entries (a ground looking for the
 *  tiles on it), along the level's list. */
export function neighbours(s: Detector, r: number) {
  const { ranks, entry, faces, keys, cells, buckets } = s
  const stamp = ++ranks.stamp
  s.foundCount = 0
  let walked = 0
  for (let e = ranks.head[r]; e >= 0; e = entry.next[e]) {
    const count = shared(s, e)
    if (!count) continue
    walked++
    s.done.walked++
    for (let level = 0; level < GRID_LEVELS; level++) {
      const held = s.levelCount[level]
      if (!held) continue
      if (faces.reach(e, level, cells) * count > held) {
        for (let g = s.levelHead[level]; g >= 0; g = entry.levelAfter[g]) meet(s, r, e, g, stamp)
        continue
      }
      for (let k = 0; k < count; k++)
        for (let x = cells[0]; x <= cells[3]; x++)
          for (let y = cells[1]; y <= cells[4]; y++)
            for (let z = cells[2]; z <= cells[5]; z++)
              for (
                let g = buckets.get(bucketOf(keys[k], level, x, y, z)) - 1;
                g >= 0;
                g = entry.after[g]
              )
                meet(s, r, e, g, stamp)
    }
  }
  return walked
}

/** The placements of `found` above `r` queued. */
const pushAbove = (s: Detector, r: number) => {
  for (let i = 0; i < s.foundCount; i++)
    if (under(s.ranks, r, s.found[i])) s.queue.push(s.ranks, s.found[i])
}

/** The faces of `r` out of the map. */
export function unplace(s: Detector, r: number) {
  const { entry, buckets, ranks } = s
  for (let e = ranks.head[r]; e >= 0; e = entry.next[e]) {
    const before = entry.before[e],
      after = entry.after[e]
    // The bucket's first entry is held plus one: the last one out writes 0, which removes the bucket.
    if (before >= 0) entry.after[before] = after
    else buckets.set(entry.key[e], after + 1)
    if (after >= 0) entry.before[after] = before
    s.planes.add(entry.plane[e], -1)
    const level = s.faces.level(e),
      above = entry.levelBefore[e],
      below = entry.levelAfter[e]
    if (above >= 0) entry.levelAfter[above] = below
    else s.levelHead[level] = below
    if (below >= 0) entry.levelBefore[below] = above
    s.levelCount[level]--
    s.faces.release(e)
  }
  ranks.head[r] = -1
}

/** Entry `e` of placement `r` into the bucket of its plane, level and cell, and into its level's list. */
function link(s: Detector, r: number, e: number) {
  fitEntry(s, e)
  const { entry, buckets, ranks, keys, cells } = s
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
  const head = s.levelHead[level]
  entry.levelBefore[e] = -1
  entry.levelAfter[e] = head
  if (head >= 0) entry.levelBefore[head] = e
  s.levelHead[level] = e
  s.levelCount[level]++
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
        placed++
      }
  return placed
}

const setLayer = (s: Detector, r: number, layer: number, changed: Changed) => {
  const { ranks, holding } = s
  if (ranks.layer[r]) holding[ranks.layer[r]]--
  if (layer) holding[layer]++
  ranks.layer[r] = layer
  changed(r)
}

/** What looking at a placement costs a flush (`FLUSH_COST`): a face placed one, a face walked (`neighbours`) this many more —
 *  measured, some 0.6 µs a face placed (alone in its plane: one probe, no walk) and 2.5 µs more a face walked.
 *  @internal */
export const WALKED_FACE = 4

/** Placement `r` looked at again: those above it before queued — none to look for when no placement was found above it since
 *  it was last looked at —, its faces placed again where it stands, it queued, or on layer 0 when its faces are alone in their
 *  planes (a placement coming later into one of them finds it); what it cost (`WALKED_FACE`). */
function settle(s: Detector, r: number, changed: Changed) {
  const { ranks } = s
  const at = MARK_WORDS * r
  ranks.mark[at] = s.queue.flush
  ranks.mark[at + 3] = 0
  let walked = 0
  if (ranks.mark[at + 5]) {
    walked = neighbours(s, r)
    pushAbove(s, r)
    ranks.mark[at + 5] = 0
  }
  unplace(s, r)
  const order = s.source.order(r)
  ranks.order[r] = Number.isFinite(order) ? order : 0
  const placed = place(s, r)
  const sharing = crowded(s, r)
  if (sharing) s.queue.push(ranks, r)
  else if (ranks.layer[r]) setLayer(s, r, 0, changed)
  holdOver(s, r, changed)
  return placed + WALKED_FACE * (walked + sharing)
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
  } else s.overRanks[s.overRanks.indexOf(r)] = s.overRanks[--s.overCount]
  changed(r)
}

/** Placement `r`'s layer: the one found for it, or for a placement drawn over the faces it lies on, the deepest a face is drawn
 *  on — its own layer (`LINE_DEPTH_LAYER`) lifts it above every face, whichever it lies on. */
const layerOf = (s: Detector, r: number) =>
  r >= s.ranks.layer.length ? 0 : s.ranks.over[r] ? s.overLayer : s.ranks.layer[r]

/** The layer of `r` found from those under it; those above it queued when it moved, or when `r` itself was looked at again. */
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
  const moved = layer !== ranks.layer[r]
  if (moved) setLayer(s, r, layer, changed)
  if (moved || ranks.mark[MARK_WORDS * r] === s.queue.flush) pushAbove(s, r)
}

/** @internal What a flush spends at most (`WALKED_FACE`), some 0.4 ms, the placements at rest looked at first, the others at the next
 *  flushes: a placement or a move is looked at the image it comes in, and a crowd of bodies moving at once — ten thousand
 *  crates falling — costs an image some hundred microseconds, never the crowd. One placement is always looked at, whatever its
 *  faces. The layers do not hang on which flush looks at a placement: every order of arrival gives the same.
 *  @internal */
export const FLUSH_COST = 768

/** The marked placements looked at again until `FLUSH_COST` is spent — those that kept their pose since the flush before
 *  first, a pile come to rest taking its layers before the bodies still in flight, then those moving, each kind oldest marked
 *  first —, then the layers of those they reach found in order: what it did, in the detector's one answer (`done`), read before
 *  the next flush. `compiled` is the deepest layer a face the detector lays out none of is drawn on, a compiled primitive's own
 *  stack (`sessionCoplanar.ts`): the placements drawn over the faces reach over it too. */
function flush(s: Detector, changed: Changed, compiled: number): CoplanarFlush {
  const out = s.done
  out.deepest = out.clamped = out.walked = out.laid = 0
  if (!s.dirtyCount) return out
  const { ranks, dirty } = s
  const now = s.queue.flush
  let spent = 0,
    kept = 0
  for (let i = 0; i < s.dirtyCount; i++) {
    const r = dirty[i]
    if (spent < FLUSH_COST && ranks.mark[MARK_WORDS * r + 4] !== now)
      spent += settle(s, r, changed) || 1
    else dirty[kept++] = r
  }
  let looked = 0
  for (; looked < kept && spent < FLUSH_COST; looked++)
    spent += settle(s, dirty[looked], changed) || 1
  dirty.copyWithin(0, looked, kept)
  s.dirtyCount = kept - looked
  // Every order looked at is final now: the queued placements go to the heap, and come out lowest first.
  s.queue.open(s.ranks)
  for (let r = s.queue.pop(s.ranks); r >= 0; r = s.queue.pop(s.ranks)) findLayer(s, r, changed, out)
  s.queue.close()
  for (let layer = DEEPEST_PLACED_LAYER; layer > 0 && !out.deepest; layer--)
    if (s.holding[layer] > 0) out.deepest = layer
  // The placements drawn over the faces take the deepest layer a face is drawn on, placed or compiled, their own step left
  // free above it: each told when it moves.
  const over = clamp(out.deepest, compiled, DEEPEST_PLACED_LAYER)
  if (over !== s.overLayer) {
    s.overLayer = over
    for (let i = 0; i < s.overCount; i++) changed(s.overRanks[i])
  }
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
 * function of the placements' faces, orders and serials alone: every order of arrival gives the same. A placement drawn over
 * the faces it lies on by a layer of its own — a line, a guide — takes the deepest layer a face is drawn on, a placement's or
 * the one the compiler stacked a primitive's own surfaces to (a decal compiled onto a face), so that its own shows it over
 * every face, layered or not (`CoplanarSource.drawnOver`).
 *
 * Run when a placement is placed, moved, shown, hidden or ordered again (`place`, `move`, then `flush`), never per image:
 * a placement's neighbours are the entries of the plane map's buckets its faces reach — those of one plane, shown one way, in
 * the cells of each grid level its faces' boxes reach (`placedFaces.ts`) —, its work the faces of its planes and the placements
 * above it whose layer moves, never the whole plane: ten thousand crates on one floor cost a crate's moves its own cells. A face
 * alone in its plane — a crate tumbling in the air — costs one probe of the plane counts, no walk and no layout. Nothing
 * allocates once its tables hold the placements. A layer past `DEEPEST_PLACED_LAYER` is held there, and counted
 * (`CoplanarFlush.clamped`): a line's own step stays free above it.
 */
export function createCoplanarLayers(source: CoplanarSource) {
  const s = detectorOf(source)
  const fit = (r: number) => fitRanks(s.ranks, r)
  return joined({
    /** Placement `r` placed, or seated on another object: it takes the next serial, above every placement before it. */
    place(r: number) {
      fit(r)
      s.ranks.serial[r] = ++s.serials
      s.ranks.mark[MARK_WORDS * r + 4] = s.queue.flush
      markDirty(s, r)
    },
    /** Placement `r` moved, shown or hidden — a hidden one has no faces (`CoplanarSource.faces`): its layer falls to 0, those
     *  above it come down —, or its object's `renderOrder` changed: looked at again at the next flush. */
    move(r: number) {
      fit(r)
      if (!s.ranks.serial[r]) return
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
    levelHead: new Int32Array(GRID_LEVELS).fill(-1),
    levelCount: new Int32Array(GRID_LEVELS),
    ranks: {
      serial: new Float64Array(0),
      order: new Float64Array(0),
      layer: new Uint8Array(0),
      over: new Uint8Array(0),
      head: new Int32Array(0),
      mark: new Uint32Array(0),
      stamp: 0,
    },
    entry: {
      owner: new Int32Array(0),
      next: new Int32Array(0),
      before: new Int32Array(0),
      after: new Int32Array(0),
      key: new Int32Array(0),
      plane: new Int32Array(0),
      levelBefore: new Int32Array(0),
      levelAfter: new Int32Array(0),
    },
    queue: createCoplanarQueue(),
    serials: 0,
    dirty: new Int32Array(8),
    dirtyCount: 0,
    found: new Int32Array(8),
    foundCount: 0,
    keys: new Uint32Array(16),
    cells: new Float64Array(6),
    holding: new Int32Array(DEEPEST_PLACED_LAYER + 1),
    overRanks: new Int32Array(8),
    overCount: 0,
    overLayer: 0,
    done: { deepest: 0, clamped: 0, walked: 0, laid: 0 },
  }
}

/** The words by rank grown to hold rank `r`. */
function fitRanks(ranks: RankWords, r: number) {
  if (r < ranks.serial.length) return
  ranks.serial = grownWords(ranks.serial, r + 1)
  ranks.order = grownWords(ranks.order, r + 1)
  ranks.layer = grownWords(ranks.layer, r + 1)
  ranks.over = grownWords(ranks.over, r + 1)
  ranks.head = grownWords(ranks.head, r + 1, -1)
  ranks.mark = grownWords(ranks.mark, MARK_WORDS * (r + 1))
}

export type CoplanarLayers = ReturnType<typeof createCoplanarLayers>
