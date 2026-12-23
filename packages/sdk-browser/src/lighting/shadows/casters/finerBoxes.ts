/**
 * THE CLUSTERS WHOSE FINER GROUP CAME IN, AS SHADOW CHANGES (`GpuSelection.finer`): what the maps draw
 * again as streaming lands. Two boxes a group: the coarser cluster's — the pages it was drawn into for want
 * of that group are marked as waiting (`PAGED_SHADOW_META_DEFERRED`), and those alone are drawn again
 * under it — and, where the finer shapes reach out of every coarser one, theirs: a page they touch lacks
 * them, waiting or not. Both carry the error the coarser cluster is judged by, so that the mips that
 * leave that error, which ask no finer level, keep every page (`pagedShadowAsksFiner`,
 * `../../../modules/shadows/pagedShadow/invalidationWgsl.ts`).
 *
 * At most `FINER_PAGES` boxes a frame. Where the groups of every placement are more — a forest —, a box
 * holds the placements of a zone, a cell of a grid widened until its zones fit: never the world, but
 * for casters all over it.
 */
import { boxEmpty, boxTransform, boxUnion } from '../../../../../math/src/geometry/box.ts'
import { length3, transformAffinePoint } from '../../../../../math/src/vector/vector.ts'
import { FINER_PAGES, type FinerShare } from '../../../geometry/dag/finerPages.ts'
import { finerGroup } from '../../../geometry/cut/links.ts'
import { rootOf } from '../../../geometry/selection/placements.ts'
import { rootWorldBox, worldStretch } from '../../../geometry/selection/rootWorld.ts'
import type { PageRec } from '../../../geometry/selection/types.ts'
import { castsIntoMaps } from '../../../materials/surface/transparentShadow.ts'
import { rowBox, rowGrowth } from '../../../visibility/hiz/corners.ts'
import type { FollowRuntime } from './followChanges.ts'
import { growClusterBox } from './spheres.ts'

/** What a box says of its clusters: all move; finer shapes that reach out of the coarser ones. */
const MOVING = 1,
  REACH = 2
/** An error every map shows. */
const ANY_ERROR = 1e30

/** The cells a grid counts each way from the origin along an axis: a key of three is a small integer, which
 *  a forest looks up once a tree. */
const CELLS = 1 << 9

/** The cell of side `side` the centre of `box` lies in along axis `a`. */
const cellAlong = (box: ArrayLike<number>, a: number, side: number) =>
  Math.floor((box[a] + box[3 + a]) / 2 / side) + CELLS

/** The key of the cell of side `side` the centre of the flat box `box` lies in; -1 past the grid. */
function cellOf(box: ArrayLike<number>, side: number) {
  const x = cellAlong(box, 0, side),
    y = cellAlong(box, 1, side),
    z = cellAlong(box, 2, side)
  if (!(x >= 0 && y >= 0 && z >= 0 && x < 2 * CELLS && y < 2 * CELLS && z < 2 * CELLS)) return -1
  return (x * 2 * CELLS + y) * 2 * CELLS + z
}

/** What the list holds, shared by the functions below and the object `createFinerBoxes` returns. */
interface FinerStore {
  readonly capacity: number
  count: number
  /** The side of a zone's cell (0: none yet), and the box of each cell. */
  side: number
  readonly zones: Map<number, number>
  readonly boxes: Float64Array
  /** Of each box: its error, the radius it is judged in, and the boxes joined in it. */
  readonly facts: Float64Array
  readonly flags: Uint8Array
  /** The box and the facts `widen` moves. */
  readonly held: Float64Array
  readonly heldFacts: Float64Array
}

/** The flat box `b` and its facts `f` joined to box `k`, a new one where it is the count. */
function grow(
  store: FinerStore,
  k: number,
  b: ArrayLike<number>,
  f: ArrayLike<number>,
  flag: number,
) {
  const { boxes, facts, flags } = store
  if (k === store.count) {
    store.count++
    boxEmpty(boxes, k * 6)
    facts.fill(0, k * 3, k * 3 + 3)
    flags[k] = MOVING
  }
  boxUnion(boxes, k * 6, b[0], b[1], b[2], b[3], b[4], b[5])
  facts[k * 3] = Math.max(facts[k * 3], f[0])
  facts[k * 3 + 1] = Math.max(facts[k * 3 + 1], f[1])
  facts[k * 3 + 2] += f[2]
  flags[k] = (flags[k] & flag & MOVING) | ((flags[k] | flag) & REACH)
}

/** The zones made twice as wide, each box joined to the first of its zone. */
function widen(store: FinerStore) {
  const { zones, boxes, facts, flags, held, heldFacts, count } = store
  store.side *= 2
  zones.clear()
  store.count = 0
  for (let k = 0; k < count; k++) {
    held.set(boxes.subarray(k * 6, k * 6 + 6))
    heldFacts.set(facts.subarray(k * 3, k * 3 + 3))
    const cell = cellOf(held, store.side),
      to = zones.get(cell) ?? store.count
    zones.set(cell, to)
    grow(store, to, held, heldFacts, flags[k])
  }
}

/** The rank the flat box `box` takes: that of its zone's, else a new one, the zones widened until the grid
 *  holds it and the list has a place. */
function zoneOf(store: FinerStore, box: ArrayLike<number>) {
  const { zones } = store
  let cell = cellOf(box, store.side)
  // A box that is not finite lies in no cell, however wide.
  const finite = cell >= 0 || Number.isFinite(box[0] + box[1] + box[2] + box[3] + box[4] + box[5])
  for (; finite && cell < 0; cell = cellOf(box, store.side)) widen(store)
  const held = zones.get(cell)
  if (held !== undefined) return held
  for (; store.count === store.capacity; cell = cellOf(box, store.side)) widen(store)
  const k = zones.get(cell) ?? store.count
  zones.set(cell, k)
  return k
}

/** The boxes declared since the last plan, `capacity` at most, read then consumed as the world's changes
 *  are (`sdk-core/src/scene/light/shadow/changes.ts`). */
export function createFinerBoxes(capacity = FINER_PAGES) {
  const store: FinerStore = {
    ...{ capacity, count: 0, side: 0, zones: new Map() },
    boxes: new Float64Array(capacity * 6),
    facts: new Float64Array(capacity * 3),
    flags: new Uint8Array(capacity),
    ...{ held: new Float64Array(6), heldFacts: new Float64Array(3) },
  }
  const { boxes, facts, flags } = store,
    entered = new Float64Array(3)
  const read = {
    ...{ min: boxes.subarray(0, 3), max: boxes.subarray(3, 6) },
    ...{ moving: false, reach: false, error: 0, radius: 0 },
  }
  const list = {
    count: () => store.count,
    /** The flat box `box` entered: its error over the maps' tolerance, judged within `radius` of its
     *  centre; its casters all `moving`; the finer shapes that `reach` out of the coarser. Apart, or joined
     *  `byZone` to those of its zone: a cell of a grid as fine as the list holds. */
    enter(box: Float64Array, { error, radius, moving, reach, byZone }: FinerFacts) {
      entered[0] = Math.min(error, ANY_ERROR)
      entered[1] = radius
      entered[2] = 1
      store.side ||= Math.max(1, box[3] - box[0], box[4] - box[1], box[5] - box[2])
      if (!byZone) while (store.count === capacity) widen(store)
      const k = byZone ? zoneOf(store, box) : store.count
      grow(store, k, box, entered, (moving ? MOVING : 0) | (reach ? REACH : 0))
    },
    /** Box `k`: its bounds, and its facts as `enter` took them. */
    read(k: number) {
      const min = (read.min = boxes.subarray(k * 6, k * 6 + 3)),
        max = (read.max = boxes.subarray(k * 6 + 3, k * 6 + 6))
      read.moving = (flags[k] & MOVING) !== 0
      read.reach = (flags[k] & REACH) !== 0
      read.error = facts[k * 3]
      // A radius is about the centre of the box joined, which lies in this one.
      const across = length3(max[0] - min[0], max[1] - min[1], max[2] - min[2])
      read.radius = facts[k * 3 + 1] + (facts[k * 3 + 2] > 1 ? across / 2 : 0)
      return read
    },
    settled() {
      store.count = store.side = 0
      store.zones.clear()
    },
  }
  return list as Readonly<typeof list>
}

/** What a box says of its clusters (`createFinerBoxes`). */
interface FinerFacts {
  error: number
  radius: number
  moving: boolean
  reach: boolean
  byZone: boolean
}

/** What a share's boxes are made of, in its own space: the coarser clusters, and per finer group whose
 *  shapes reach out of every coarser cluster it replaces, their box and one of those clusters. */
interface FinerShapes {
  share: FinerShare
  coarser: PageRec[]
  reaching: { box: Float64Array; from: PageRec }[]
}

/** Whether the box of `inner` lies in that of `outer`. */
const holdsBox = (outer: PageRec, inner: PageRec) => {
  const o = rowBox(outer),
    i = rowBox(inner)
  for (let a = 0; a < 3; a++) if (i.min[a] < o.min[a] || i.max[a] > o.max[a]) return false
  return true
}

/** The shapes of `share`, none where no cluster of it that casts was drawn for want of a finer one. */
function shapesOf({ layout }: FollowRuntime, share: FinerShare): FinerShapes | null {
  const { structure, pageCount, ranks } = share
  if (!structure) return null
  const recordAt = (rank: number) =>
    layout.recordOf(layout.placement.baseOfRoot[share.first] + rank)
  const shapes: FinerShapes = { share, coarser: [], reaching: [] },
    groups = new Set<number>()
  for (let i = 0, n = ranks?.length ?? pageCount; i < n; i++) {
    const rank = ranks ? ranks[i] : i,
      group = finerGroup(structure, rank),
      rec = group < 0 ? undefined : recordAt(rank)
    // A cluster of no error shows none: no map draws it for want of a finer one.
    if (!rec || !castsIntoMaps(rec) || !rec.lodError) continue
    shapes.coarser.push(rec)
    if (groups.has(group)) continue
    groups.add(group)
    const { outputs, outputOffsets, children, childOffsets } = structure
    const coarser = Array.from(
      outputs.subarray(outputOffsets[group], outputOffsets[group + 1]),
      recordAt,
    )
    const box = new Float64Array(6)
    boxEmpty(box, 0)
    let reaches = false
    for (let c = childOffsets[group]; c < childOffsets[group + 1]; c++) {
      const finer = recordAt(children[c])
      if (!finer || coarser.some((from) => from && holdsBox(from, finer))) continue
      const { min, max } = rowBox(finer)
      boxUnion(box, 0, min[0], min[1], min[2], max[0], max[1], max[2])
      reaches = true
    }
    if (reaches) shapes.reaching.push({ box, from: rec })
  }
  return shapes.coarser.length ? shapes : null
}

const world = new Float64Array(6),
  ball = new Float64Array(3),
  middle = new Float64Array(3)

/** The farthest from the centre of the flat box `world` the ball `rec`'s error is judged in lies, under
 *  the placement of matrix `e` and stretch `stretch`. */
function judgedWithin(rec: Pick<PageRec, 'sphere'>, e: ArrayLike<number>, stretch: number) {
  const s = rec.sphere
  if (!s) return 0
  transformAffinePoint(ball, e, s[0], s[1], s[2], 0)
  for (let a = 0; a < 3; a++) middle[a] = (world[a] + world[3 + a]) / 2
  return length3(ball[0] - middle[0], ball[1] - middle[1], ball[2] - middle[2]) + s[3] * stretch
}

/** Each placement of the shares, its clusters boxed one by one. */
function boxApart(rt: FollowRuntime, shapes: FinerShapes[], tolerance: number) {
  const { finer, mobility } = rt.lights,
    roots = rt.layout.selectionRoots
  for (const { share, coarser, reaching } of shapes)
    share.visit((w) => {
      const root = rootOf(roots, w)
      if (root.parked) return
      const stretch = worldStretch(root),
        moving = mobility.cachedDynamic(w),
        e = root.world.elements
      const enter = (rec: PageRec, reach: boolean) => {
        const error = ((rec.sphere ? rec.lodError! : ANY_ERROR) * stretch) / tolerance
        const radius = judgedWithin(rec, e, stretch)
        finer.enter(world, { error, radius, moving, reach, byZone: false })
      }
      for (const rec of coarser) {
        boxEmpty(world, 0)
        growClusterBox(rec, roots, world, w)
        enter(rec, false)
      }
      for (const { box, from } of reaching) {
        boxTransform(world, 0, box, 0, e)
        const reach = rowGrowth(from, root.reach) * stretch
        for (let a = 0; a < 3; a++) {
          world[a] -= reach
          world[3 + a] += reach
        }
        enter(from, true)
      }
    })
}

/** The largest error of `recs`, judged in one ball that holds each of theirs. */
function judgedTogether(recs: readonly PageRec[]) {
  let lodError = 0,
    radius = 0
  const centre = recs[0].sphere ?? [0, 0, 0, 0]
  for (const { sphere: s, lodError: error } of recs) {
    lodError = Math.max(lodError, s ? error! : ANY_ERROR)
    if (s)
      radius = Math.max(
        radius,
        length3(s[0] - centre[0], s[1] - centre[1], s[2] - centre[2]) + s[3],
      )
  }
  return { lodError, sphere: [centre[0], centre[1], centre[2], radius] }
}

/** The placements of the shares boxed whole, those of a zone together. */
function boxByZone(rt: FollowRuntime, shapes: FinerShapes[], tolerance: number) {
  const { finer, mobility } = rt.lights,
    roots = rt.layout.selectionRoots
  for (const { share, coarser, reaching } of shapes) {
    const judged = judgedTogether(coarser)
    share.visit((w) => {
      const root = rootOf(roots, w),
        box = root.parked ? undefined : rootWorldBox(root)
      if (!box) return
      const stretch = worldStretch(root),
        grown = (root.reach ?? 0) * stretch
      for (let a = 0; a < 3; a++) {
        world[a] = box[a] - grown
        world[3 + a] = box[3 + a] + grown
      }
      finer.enter(world, {
        error: (judged.lodError * stretch) / tolerance,
        radius: judgedWithin(judged, root.world.elements, stretch),
        moving: mobility.cachedDynamic(w),
        reach: reaching.length > 0,
        byZone: true,
      })
    })
  }
}

/**
 * The boxes of the clusters whose finer group came in since the last image, entered into
 * `lights.finer`; `tolerance`: the pixels an error may span in the maps (`shadowSelectionPixelError`).
 * Nothing named, nothing is walked. A frame no shadow is planned in keeps them named.
 */
export function shadowsFollowFiner(rt: FollowRuntime, tolerance: number) {
  const selection = rt.run?.gpuSelection
  if (!selection?.finer.waiting || !rt.lights.store.count) return
  // A plan dropped since left its boxes: this one's follow them.
  const shapes: FinerShapes[] = []
  let apart = rt.lights.finer.count()
  for (const share of selection.finer.take()) {
    const found = shapesOf(rt, share)
    if (!found) continue
    shapes.push(found)
    apart += share.placements * (found.coarser.length + found.reaching.length)
  }
  if (apart <= FINER_PAGES) boxApart(rt, shapes, tolerance)
  else boxByZone(rt, shapes, tolerance)
}
