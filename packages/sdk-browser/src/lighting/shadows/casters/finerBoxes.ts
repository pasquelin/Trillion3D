/**
 * THE CLUSTERS WHOSE FINER GROUP CAME IN, AS SHADOW CHANGES (`GpuSelection.finer`): what the maps draw
 * again as streaming lands. Two boxes a group: the coarser cluster's — the pages it was drawn into for want
 * of that group are marked as waiting (`PAGED_SHADOW_META_DEFERRED`), and those alone are drawn again
 * under it — and, where the finer shapes reach out of every coarser one, theirs: a page they touch lacks
 * them, waiting or not. Both carry the error the coarser cluster is judged by, so that the mips that
 * leave that error, which ask no finer level, keep every page (`pagedShadowAsksFiner`,
 * `../../../modules/shadows/pagedShadow/invalidationWgsl.ts`).
 *
 * At most `FINER_PAGES` boxes a frame (`finerList.ts`). The placements of a share past `ZONES` — a forest —
 * are told by zones kept from one arrival to the next (`finerZones.ts`): an arrival reads those, never
 * the placements. The groups of small shares that are more than fit are told by zones too, made at once.
 */
import { boxEmpty, boxTransform, boxUnion } from '../../../../../math/src/geometry/box.ts'
import { length3, transformAffinePoint } from '../../../../../math/src/vector/vector.ts'
import { FINER_PAGES, type FinerShare } from '../../../geometry/dag/finerPages.ts'
import { finerGroup } from '../../../geometry/cut/links.ts'
import { rootOf } from '../../../geometry/selection/placements.ts'
import { worldStretch } from '../../../geometry/selection/rootWorld.ts'
import type { PageRec } from '../../../geometry/selection/types.ts'
import { castsIntoMaps } from '../../../materials/surface/transparentShadow.ts'
import { rowBox, rowGrowth } from '../../../visibility/hiz/corners.ts'
import type { FollowRuntime } from './followChanges.ts'
import { ANY_ERROR, createFinerList, type FinerList } from './finerList.ts'
import { createFinerZones, placementBox, ZONES } from './finerZones.ts'
import { growClusterBox } from './spheres.ts'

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

/** The boxes a frame's plan reads (`shadowsFollowFiner`). */
export const createFinerBoxes = (): FinerList => createFinerList(FINER_PAGES)

const world = new Float64Array(6),
  ball = new Float64Array(3),
  middle = new Float64Array(3)

/** The farthest from the centre of the flat box `box` the ball `rec`'s error is judged in lies, under
 *  the placement of matrix `e` and stretch `stretch`. */
function judgedWithin(
  rec: Pick<PageRec, 'sphere'>,
  box: ArrayLike<number>,
  e: ArrayLike<number>,
  stretch: number,
) {
  const s = rec.sphere
  if (!s) return 0
  transformAffinePoint(ball, e, s[0], s[1], s[2], 0)
  for (let a = 0; a < 3; a++) middle[a] = (box[a] + box[3 + a]) / 2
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
        const radius = judgedWithin(rec, world, e, stretch)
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
function boxTogether(rt: FollowRuntime, shapes: FinerShapes[], tolerance: number) {
  const { finer, mobility } = rt.lights,
    roots = rt.layout.selectionRoots
  for (const { share, coarser, reaching } of shapes) {
    const judged = judgedTogether(coarser)
    share.visit((w) => {
      const root = rootOf(roots, w),
        box = placementBox(root)
      if (!box) return
      const stretch = worldStretch(root)
      finer.enter(box, {
        error: (judged.lodError * stretch) / tolerance,
        radius: judgedWithin(judged, box, root.world.elements, stretch),
        moving: mobility.cachedDynamic(w),
        reach: reaching.length > 0,
        byZone: true,
      })
    })
  }
}

const zoned = new Float64Array(6)

/** The zones a share's placements are kept in, one box each. */
function boxZones(
  rt: FollowRuntime,
  { share, coarser, reaching }: FinerShapes,
  zones: FinerList,
  tolerance: number,
) {
  if (!zones.count()) return
  const { lodError, sphere: s } = judgedTogether(coarser),
    local = rootOf(rt.layout.selectionRoots, share.first).localBox!
  // From the centre of a placement's box to the far side of its ball, before its stretch.
  const across = length3(
    s[0] - (local[0] + local[3]) / 2,
    s[1] - (local[1] + local[4]) / 2,
    s[2] - (local[2] + local[5]) / 2,
  )
  for (let k = 0; k < zones.count(); k++) {
    // A zone's error is the largest stretch of its placements (`finerZones.ts`).
    const { min, max, error: stretch, radius, moving } = zones.read(k)
    zoned.set(min)
    zoned.set(max, 3)
    rt.lights.finer.enter(zoned, {
      error: (lodError * stretch) / tolerance,
      radius: radius + (across + s[3]) * stretch,
      ...{ moving, reach: reaching.length > 0, byZone: false },
    })
  }
}

/**
 * The boxes of the clusters whose finer group came in since the last image, entered into
 * `lights.finer`; `tolerance`: the pixels an error may span in the maps (`shadowSelectionPixelError`).
 * Nothing named, nothing is walked. A frame no shadow is planned in keeps them named, and so does one
 * that has not read all the placements of a large share (`finerZones.ts`), or has no room left for its
 * zones: whether one is (`FinerList.owed`), the next frame tells it.
 */
export function shadowsFollowFiner(rt: FollowRuntime, tolerance: number) {
  const pages = rt.run?.gpuSelection?.finer,
    { finer, store, mobility } = rt.lights
  finer.owed = false
  if (!pages?.waiting || !store.count) return
  const zones = (pages.zones ??= createFinerZones(pages, {
    root: (w) => rootOf(rt.layout.selectionRoots, w),
    moves: mobility.moves,
  }))
  zones.follow()
  const shapes: FinerShapes[] = []
  let apart = 0
  const all = pages.take((share) => {
    const large = share.placements > ZONES,
      list = large ? zones.of(share) : undefined
    if (large && (!list || (finer.count() && finer.count() + list.count() > FINER_PAGES)))
      return false
    const found = shapesOf(rt, share)
    if (!found) return true
    if (list) boxZones(rt, found, list, tolerance)
    else {
      shapes.push(found)
      apart += share.placements * (found.coarser.length + found.reaching.length)
    }
    return true
  })
  finer.owed = !all
  // Those of the zones before, and of a plan dropped since, stand in the list.
  if (finer.count() + apart <= FINER_PAGES) boxApart(rt, shapes, tolerance)
  else boxTogether(rt, shapes, tolerance)
}
