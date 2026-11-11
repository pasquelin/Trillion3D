import { MAX_DEPTH_LAYER } from '../../../../sdk-core/src/lod/depthLayer.ts'
import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import type { FlatFaces } from './flatFaces.ts'
import { createPlacedFaces, type PlacedFaces } from './placedFaces.ts'
import {
  createCoplanarQueue,
  grownWords,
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
}

/** What a flush did: the deepest layer a placement holds now, and how many wanted one deeper than `MAX_DEPTH_LAYER`. */
export type CoplanarFlush = { deepest: number; clamped: number }

/** Told of each placement whose layer changed. */
type Changed = (rank: number) => void

/** The entries of the placed faces: each its placement, the next of that placement's, its bucket's neighbours and number. */
type ByEntry = {
  owner: Int32Array
  next: Int32Array
  before: Int32Array
  after: Int32Array
  key: Float64Array
}

/** What the detector holds between calls. */
interface Detector {
  readonly source: CoplanarSource
  readonly faces: PlacedFaces
  /** Bucket number to its first entry: the plane map. */
  readonly buckets: Map<number, number>
  readonly ranks: RankWords
  entry: ByEntry
  readonly queue: CoplanarQueue
  serials: number
  /** The placements to look at again at the next flush. */
  dirty: Int32Array
  dirtyCount: number
  /** One placement's neighbours (`neighbours`), and the bucket numbers of one entry. */
  found: Int32Array
  foundCount: number
  readonly keys: Float64Array
  /** How many placements hold each layer above 0: the deepest is the last counted. */
  readonly holding: Int32Array
}

const fitEntry = (s: Detector, e: number) => {
  if (e < s.entry.owner.length) return
  const { owner, next, before, after, key } = s.entry
  s.entry = {
    owner: grownWords(owner, e + 1),
    next: grownWords(next, e + 1),
    before: grownWords(before, e + 1),
    after: grownWords(after, e + 1),
    key: grownWords(key, e + 1),
  }
}

const markDirty = (s: Detector, r: number) => {
  const { ranks, queue } = s
  if (ranks.mark[3 * r] === queue.flush) return
  ranks.mark[3 * r] = queue.flush
  s.dirty = grownWords(s.dirty, s.dirtyCount + 1)
  s.dirty[s.dirtyCount++] = r
}

/** The placements whose faces lie in one plane with a face of `r`, shown the same way, and overlap it: into `found`. */
function neighbours(s: Detector, r: number) {
  const { ranks, entry, faces, keys } = s
  const stamp = ++ranks.stamp
  s.foundCount = 0
  for (let e = ranks.head[r]; e >= 0; e = entry.next[e]) {
    const count = faces.planeKeys(e, keys)
    for (let k = 0; k < count; k++)
      for (let g = s.buckets.get(keys[k]) ?? -1; g >= 0; g = entry.after[g]) {
        const y = entry.owner[g]
        if (y === r || ranks.mark[3 * y + 2] === stamp) continue
        if (!faces.coplanar(e, g) || !faces.overlap(e, g)) continue
        ranks.mark[3 * y + 2] = stamp
        s.found = grownWords(s.found, s.foundCount + 1)
        s.found[s.foundCount++] = y
      }
  }
}

/** The placements of `found` above `r` queued. */
const pushAbove = (s: Detector, r: number) => {
  for (let i = 0; i < s.foundCount; i++)
    if (under(s.ranks, r, s.found[i])) s.queue.push(s.ranks, s.found[i])
}

/** The faces of `r` out of the map. */
function unplace(s: Detector, r: number) {
  const { entry, buckets, ranks } = s
  for (let e = ranks.head[r]; e >= 0; e = entry.next[e]) {
    const before = entry.before[e],
      after = entry.after[e]
    if (before >= 0) entry.after[before] = after
    else if (after >= 0) buckets.set(entry.key[e], after)
    else buckets.delete(entry.key[e])
    if (after >= 0) entry.before[after] = before
    s.faces.release(e)
  }
  ranks.head[r] = -1
}

/** Entry `e` of placement `r` into its own bucket. */
function link(s: Detector, r: number, e: number) {
  fitEntry(s, e)
  const { entry, buckets, ranks, keys } = s
  entry.owner[e] = r
  entry.next[e] = ranks.head[r]
  ranks.head[r] = e
  s.faces.planeKeys(e, keys)
  const first = buckets.get(keys[0]) ?? -1
  entry.key[e] = keys[0]
  entry.before[e] = -1
  entry.after[e] = first
  if (first >= 0) entry.before[first] = e
  buckets.set(keys[0], e)
}

/** The faces of `r` placed where it stands, as its material shows them — a two-sided face once each way —, into the map. */
function place(s: Detector, r: number) {
  const table = s.source.faces(r)
  if (!table) return
  const shown = s.source.shown(r),
    world = s.source.world(r)
  for (let k = 0; k < table.count; k++)
    for (let sign = 1; sign >= -1; sign -= 2)
      if (shown === 0 || shown === sign) link(s, r, s.faces.place(table, k, world, sign))
}

const setLayer = (s: Detector, r: number, layer: number, changed: Changed) => {
  const { ranks, holding } = s
  if (ranks.layer[r]) holding[ranks.layer[r]]--
  if (layer) holding[layer]++
  ranks.layer[r] = layer
  changed(r)
}

/** Placement `r` looked at again: those above it before queued, its faces placed again where it stands, it queued. */
function settle(s: Detector, r: number) {
  const { ranks } = s
  neighbours(s, r)
  pushAbove(s, r)
  unplace(s, r)
  const order = s.source.order(r)
  ranks.order[r] = Number.isFinite(order) ? order : 0
  place(s, r)
  s.queue.push(ranks, r)
}

/** The layer of `r` found from those under it; those above it queued when it moved, or when `r` itself was looked at again. */
function findLayer(s: Detector, r: number, changed: Changed, out: CoplanarFlush) {
  const { ranks } = s
  neighbours(s, r)
  let below = -1
  for (let i = 0; i < s.foundCount; i++)
    if (under(ranks, s.found[i], r)) below = Math.max(below, ranks.layer[s.found[i]])
  let layer = below + 1
  if (layer > MAX_DEPTH_LAYER) {
    out.clamped++
    layer = MAX_DEPTH_LAYER
  }
  const moved = layer !== ranks.layer[r]
  if (moved) setLayer(s, r, layer, changed)
  if (moved || ranks.mark[3 * r] === s.queue.flush) pushAbove(s, r)
}

/** The marked placements looked at again, then the layers of those they reach found in order. */
function flush(s: Detector, changed: Changed): CoplanarFlush {
  const out = { deepest: 0, clamped: 0 }
  if (!s.dirtyCount) return out
  for (let i = 0; i < s.dirtyCount; i++) settle(s, s.dirty[i])
  // Every order is final now: the queued placements go to the heap, and come out lowest first.
  s.queue.open(s.ranks)
  for (let r = s.queue.pop(s.ranks); r >= 0; r = s.queue.pop(s.ranks)) findLayer(s, r, changed, out)
  s.queue.close()
  s.dirtyCount = 0
  for (let layer = MAX_DEPTH_LAYER; layer > 0 && !out.deepest; layer--)
    if (s.holding[layer] > 0) out.deepest = layer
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
 * function of the placements' faces, orders and serials alone: every order of arrival gives the same.
 *
 * Run when a placement is placed, moved, shown, hidden or ordered again (`place`, `move`, then `flush`), never per image:
 * a placement's neighbours are the entries of the plane map's buckets its faces lie in or near — those of one plane, shown one
 * way —, its work the faces of its planes and the placements above it whose layer moves. Nothing allocates once its tables
 * hold the placements. A layer past `MAX_DEPTH_LAYER` is held there, and counted (`CoplanarFlush.clamped`).
 */
export function createCoplanarLayers(source: CoplanarSource) {
  const s: Detector = {
    source,
    faces: createPlacedFaces(),
    buckets: new Map(),
    ranks: {
      serial: new Float64Array(0),
      order: new Float64Array(0),
      layer: new Uint8Array(0),
      head: new Int32Array(0),
      mark: new Uint32Array(0),
      stamp: 0,
    },
    entry: {
      owner: new Int32Array(0),
      next: new Int32Array(0),
      before: new Int32Array(0),
      after: new Int32Array(0),
      key: new Float64Array(0),
    },
    queue: createCoplanarQueue(),
    serials: 0,
    dirty: new Int32Array(8),
    dirtyCount: 0,
    found: new Int32Array(8),
    foundCount: 0,
    keys: new Float64Array(16),
    holding: new Int32Array(MAX_DEPTH_LAYER + 1),
  }
  const fit = (r: number) => fitRanks(s.ranks, r)
  return joined({
    /** Placement `r` placed, or seated on another object: it takes the next serial, above every placement before it. */
    place(r: number) {
      fit(r)
      s.ranks.serial[r] = ++s.serials
      markDirty(s, r)
    },
    /** Placement `r` moved, shown or hidden — a hidden one has no faces (`CoplanarSource.faces`): its layer falls to 0, those
     *  above it come down —, or its object's `renderOrder` changed: looked at again at the next flush. */
    move(r: number) {
      fit(r)
      if (s.ranks.serial[r] > 0) markDirty(s, r)
    },
    /** Whether a placement waits to be looked at. */
    get pending() {
      return s.dirtyCount > 0
    },
    /** The placements marked looked at again, and those their change moves; `changed` told of each whose layer changed. */
    flush: (changed: Changed) => flush(s, changed),
    /** Placement `r`'s layer. */
    layerOf: (r: number) => (r < s.ranks.layer.length ? s.ranks.layer[r] : 0),
  })
}

/** The words by rank grown to hold rank `r`. */
function fitRanks(ranks: RankWords, r: number) {
  if (r < ranks.serial.length) return
  ranks.serial = grownWords(ranks.serial, r + 1)
  ranks.order = grownWords(ranks.order, r + 1)
  ranks.layer = grownWords(ranks.layer, r + 1)
  ranks.head = grownWords(ranks.head, r + 1, -1)
  ranks.mark = grownWords(ranks.mark, 3 * (r + 1))
}

export type CoplanarLayers = ReturnType<typeof createCoplanarLayers>
