/**
 * THE CLUSTERS WHOSE FINER GROUP CAME IN, AS SHADOW CHANGES (`GpuSelection.finer`): what the maps draw
 * again as streaming lands. Two boxes a group: the coarser cluster's — the pages it was drawn into for want
 * of that group are marked as waiting (`PAGED_SHADOW_META_DEFERRED`), and those alone are drawn again
 * under it — and, where the finer shapes reach out of every coarser one, theirs: a page they touch lacks
 * them, waiting or not. Both carry the error the coarser cluster is judged by, so that the mips that
 * leave that error, which ask no finer level, keep every page (`pagedShadowAsksFiner`,
 * `../../../modules/shadows/pagedShadow/invalidationWgsl.ts`).
 *
 * At most `FINER_PAGES` boxes a frame (`finerList.ts`): the parts of a share no frame holds are joined in
 * two, the coarser clusters' and the finer shapes'; a share the frame has no room left for waits for the next.
 * The placements of a share past `ZONES` — a forest — are told by zones kept from one arrival to the next
 * (`finerZones.ts`): an arrival reads those, never the placements. Those of smaller shares are read one
 * by one, `VISITS` a frame.
 */
import { boxEmpty, boxUnion } from '../../../../../math/src/geometry/box.ts'
import { length3 } from '../../../../../math/src/vector/vector.ts'
import { FINER_PAGES, type FinerShare } from '../../../geometry/dag/finerPages.ts'
import { finerGroup } from '../../../geometry/cut/links.ts'
import type { PageRec } from '../../../geometry/selection/types.ts'
import { castsIntoMaps } from '../../../materials/surface/transparentShadow.ts'
import { rowBox, rowGrowth } from '../../../visibility/hiz/corners.ts'
import { rootCasts } from '../pagedShadow/frame/pagedShadowCasters.ts'
import type { FollowRuntime } from './followChanges.ts'
import { ANY_ERROR, createFinerList, type FinerList } from './finerList.ts'
import { createFinerZones, pivotOf, VISITS, zonePlacement, ZONES } from './finerZones.ts'
import {
  createPlacementZones,
  ZONE_LINES,
  ZONE_PIVOT,
  type PlacementZones,
} from './placementZones.ts'

/** A part of a model that came in, in the model's space. */
interface FinerPart {
  /** Its box, and whether a deformation's reach grows it (`rowGrowth`). */
  readonly box: Float64Array
  grows: boolean
  /** The error the coarser clusters are judged by, in the ball `sphere`. */
  error: number
  sphere: ArrayLike<number>
  /** The finer shapes that reach out of the coarser ones. */
  readonly reach: boolean
}

/** Whether the box of `inner` lies in that of `outer`. */
const holdsBox = (outer: PageRec, inner: PageRec) => {
  const o = rowBox(outer),
    i = rowBox(inner)
  for (let a = 0; a < 3; a++) if (i.min[a] < o.min[a] || i.max[a] > o.max[a]) return false
  return true
}

/** The record of cluster `rank` of `share`. */
const recordOf = ({ layout }: FollowRuntime, share: FinerShare, rank: number) =>
  layout.recordOf(layout.placement.baseOfRoot[share.first] + rank)

/** Coarser cluster `rank` of `share` where a map may have drawn it for want of its finer group: it casts, and
 *  has an error to show. */
function coarserAt(rt: FollowRuntime, share: FinerShare, rank: number) {
  if (finerGroup(share.structure!, rank) < 0) return undefined
  const rec = recordOf(rt, share, rank)
  return rec && castsIntoMaps(rec) && rec.lodError ? rec : undefined
}

/** The ranks `share` names. */
const namedRanks = ({ ranks, pageCount }: FinerShare) =>
  ranks ?? Array.from({ length: pageCount }, (_, rank) => rank)

/** The part of box `box` judged as `rec` is. */
const partOf = (rec: PageRec, box: Float64Array, reach: boolean): FinerPart => ({
  ...{ box, reach, grows: rowGrowth(rec, 1) > 0 },
  ...{ error: rec.sphere ? rec.lodError! : ANY_ERROR, sphere: rec.sphere ?? [0, 0, 0, 0] },
})

/** The finer shapes of group `group` that reach out of every coarser cluster it makes, one part each. */
function reachingOf(rt: FollowRuntime, share: FinerShare, group: number, from: PageRec) {
  const { outputs, outputOffsets, children, childOffsets } = share.structure!,
    parts: FinerPart[] = []
  const coarser = Array.from(
    outputs.subarray(outputOffsets[group], outputOffsets[group + 1]),
    (rank) => recordOf(rt, share, rank),
  )
  for (let c = childOffsets[group]; c < childOffsets[group + 1]; c++) {
    const finer = recordOf(rt, share, children[c])
    if (!finer || coarser.some((by) => by && holdsBox(by, finer))) continue
    const { min, max } = rowBox(finer)
    parts.push(partOf(from, Float64Array.of(min[0], min[1], min[2], max[0], max[1], max[2]), true))
  }
  return parts
}

/** The parts of `share` that came in: each coarser cluster, and each finer shape that reaches out. */
function partsOf(rt: FollowRuntime, share: FinerShare) {
  const parts: FinerPart[] = [],
    groups = new Set<number>()
  for (const rank of namedRanks(share)) {
    const rec = coarserAt(rt, share, rank)
    if (!rec) continue
    const { min, max } = rowBox(rec)
    parts.push(partOf(rec, Float64Array.of(min[0], min[1], min[2], max[0], max[1], max[2]), false))
    const group = finerGroup(share.structure!, rank)
    if (groups.has(group)) continue
    groups.add(group)
    for (const part of reachingOf(rt, share, group, rec)) parts.push(part)
  }
  return parts
}

/** The parts that `reach`, or those that do not, as one: the box of theirs, the largest error, in a ball
 *  that holds each of theirs. None of none. */
function joined(parts: readonly FinerPart[], reach: boolean): FinerPart[] {
  const of = parts.filter((part) => part.reach === reach)
  if (!of.length) return []
  const box = new Float64Array(6),
    c = of[0].sphere
  boxEmpty(box, 0)
  let error = 0,
    radius = 0
  for (const { box: b, sphere: s, error: e } of of) {
    boxUnion(box, 0, b[0], b[1], b[2], b[3], b[4], b[5])
    error = Math.max(error, e)
    radius = Math.max(radius, length3(s[0] - c[0], s[1] - c[1], s[2] - c[2]) + s[3])
  }
  const sphere = [c[0], c[1], c[2], radius]
  return [{ box, grows: of.some((part) => part.grows), error, sphere, reach }]
}

const world = new Float64Array(6),
  ball = new Float64Array(6),
  apart = new Float64Array(3)

/** The world box of the model's box `[low, high]` — `at` where its high corner starts — grown by `grown`, under
 *  every matrix zone `k` bounds, into `out`: exact under one placement alone. */
function boxUnder(
  out: Float64Array,
  { low, high }: PlacementZones,
  k: number,
  box: ArrayLike<number>,
  at: number,
  pivot: ArrayLike<number>,
  grown: number,
) {
  const o = k * ZONE_LINES
  for (let a = 0; a < 3; a++) {
    let from = low[o + ZONE_PIVOT + a],
      to = high[o + ZONE_PIVOT + a]
    for (let c = 0; c < 3; c++) {
      const near = low[o + c * 3 + a],
        far = high[o + c * 3 + a],
        p = box[c] - pivot[c] - grown,
        q = box[at + c] - pivot[c] + grown
      from += Math.min(near * p, near * q, far * p, far * q)
      to += Math.max(near * p, near * q, far * p, far * q)
    }
    out[a] = from
    out[3 + a] = to
  }
}

/** Each of `parts` under each of `zones`, told to `finer`. */
function tell(
  finer: FinerList,
  parts: readonly FinerPart[],
  zones: PlacementZones,
  pivot: ArrayLike<number>,
  tolerance: number,
) {
  for (let k = 0; k < zones.count(); k++)
    for (const { box, grows, error, sphere, reach } of parts) {
      const stretch = zones.stretch[k]
      boxUnder(world, zones, k, box, 3, pivot, grows ? zones.reach[k] : 0)
      boxUnder(ball, zones, k, sphere, 0, pivot, 0)
      // The farthest from the box's middle the ball's centre lies.
      for (let a = 0; a < 3; a++) {
        const middle = (world[a] + world[3 + a]) / 2
        apart[a] = Math.max(middle - ball[a], ball[3 + a] - middle)
      }
      const radius = length3(apart[0], apart[1], apart[2]) + sphere[3] * stretch
      finer.enter(world, (error * stretch) / tolerance, radius, reach)
    }
}

/** The boxes a frame's plan reads (`shadowsFollowFiner`). */
export const createFinerBoxes = (): FinerList => createFinerList(FINER_PAGES)

/** The one placement of a small share being told. */
const alone = /* @__PURE__ */ createPlacementZones(1)

/**
 * The boxes of the clusters whose finer group came in since the last image, entered into
 * `lights.finer`; `tolerance`: the pixels an error may span in the maps (`shadowSelectionPixelError`).
 * Nothing named, nothing is walked but what moved, for the zones kept. A frame no shadow is planned in
 * keeps them named, and so does one that has not read the placements of a share, or has no room left for
 * its boxes: whether one is (`FinerList.owed`), the next frame tells it.
 */
export function shadowsFollowFiner(rt: FollowRuntime, tolerance: number) {
  const pages = rt.run?.gpuSelection?.finer,
    { finer, store } = rt.lights
  pages?.zones?.follow()
  if (!pages?.waiting || !store.count) return
  const roots = rt.layout.selectionRoots
  let visits = 0
  /** Whether `share` is told whole, or has nothing to tell. */
  const told = (share: FinerShare) => {
    const { placements } = share,
      large = placements > ZONES
    if (!large && visits && visits + placements > VISITS) return false
    // Nothing of it casts: its placements are not read.
    if (!share.structure || !namedRanks(share).some((rank) => coarserAt(rt, share, rank)))
      return true
    const zones = large ? (pages.zones ??= createFinerZones(pages)).of(share, roots) : undefined
    if (large && !zones) return false
    const casting: number[] = []
    if (!zones) {
      visits += placements
      share.visit((w) => {
        if (rootCasts(roots, w)) casting.push(w)
      })
    }
    const many = zones?.count() ?? casting.length
    let parts = partsOf(rt, share)
    // Joined, those of `ZONES` or `VISITS` places fit an empty list: the first share named always does.
    if (many * parts.length > FINER_PAGES) parts = [...joined(parts, false), ...joined(parts, true)]
    if (many * parts.length > finer.room()) return false
    const pivot = pivotOf(roots[share.first])
    if (zones) tell(finer, parts, zones, pivot.middle, tolerance)
    for (const w of casting) {
      alone.settled()
      zonePlacement(alone, roots, w, pivot)
      tell(finer, parts, alone, pivot.middle, tolerance)
    }
    return true
  }
  finer.owed = !pages.take(told)
}
