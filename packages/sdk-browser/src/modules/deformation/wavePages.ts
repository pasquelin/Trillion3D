import { BOX_VALUES, boxUnionBox } from '../../../../math/src/geometry/box.ts'
import { encloseTransform, ROUND, widenBox } from '../../../../math/src/geometry/boxEnclosure.ts'
import { appendTo } from '../../../../math/src/sequence/counts.ts'
import type { Waves } from '../../../../sdk-core/src/fluids/waves.ts'
import type { PageRec } from '../../geometry/selection/types.ts'
import { holdPageBoxes, releasePageBoxes } from '../../frame/render/movedGeometry.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { SessionDeformation } from './session.ts'

/** WGSL's sine and cosine stray from the true value by at most 2⁻¹¹ (the WGSL specification's
 *  accuracy of built-in functions): a wave moves a vertex by that share of its reach past the
 *  exact box. */
const TRIG_ERROR = 2 ** -11

const rest = new Float64Array(BOX_VALUES),
  world = new Float64Array(BOX_VALUES),
  shift = new Float64Array(BOX_VALUES),
  local = new Float64Array(BOX_VALUES),
  error = new Float64Array(3)

/** How far the GPU's float32 waves — the first `count` of `model` — may carry a vertex of the
 *  displaced world box `box` past the exact displacement: per wave, its reach times its sine's or
 *  cosine's error and its phase's float32 rounding (`ROUND`) at the phase's magnitude there. */
function waveSlack(model: Waves, count: number, box: Float64Array) {
  let far = 0
  for (let c = 0; c < 6; c++) far = Math.max(far, Math.abs(box[c]))
  let slack = 0
  for (let i = 0; i < Math.min(count, model.count); i++) {
    const phase = model.k[i] * 2 * far + Math.abs(model.phase[i])
    slack += (model.amplitude[i] + model.lateral[i]) * (TRIG_ERROR + ROUND * phase)
  }
  return slack
}

/** Writes into `local` the box of page `rec` of a placement at `e` (`inverse` its inverse), in its
 *  frame, where the first `count` of `model`'s waves carry its vertices — its own box with none:
 *  its rest box carried to the world with the GPU's float32 error (`encloseTransform`), grown by
 *  the displacement box of its rectangle (`Waves.displacementBox`), by the float32 waves' error
 *  and the sum's rounding (`widenBox`), then carried back the same way. False when a transform
 *  bounds nothing (a singular or non-finite pose). */
function pageBox(
  rec: PageRec,
  e: ArrayLike<number>,
  inverse: ArrayLike<number>,
  model: Waves | null,
  count: number,
) {
  rest.set(rec.min, 0)
  rest.set(rec.max, 3)
  if (!model) return (local.set(rest), true)
  if (!encloseTransform(world, rest, e, error)) return false
  model.displacementBox(world[0], world[2], world[3], world[5], shift, count)
  for (let c = 0; c < 6; c++) world[c] += shift[c]
  widenBox(world, waveSlack(model, count, world))
  return encloseTransform(local, world, inverse, error)
}

/** One record set the waves alone bound: its pages, every placement drawing them, their records (a
 *  root's never changes once it joined), and their boxes. */
type Group = {
  pages: readonly PageRec[]
  ranks: number[]
  entries: Int32Array
  boxes: Float64Array
}
/** The groups of a session's deformation (`frame`), found once for its roots: their count and
 *  which roots they were (`ranksEpoch`, which a compaction of their ranks moves). */
const plans = new WeakMap<SessionDeformation, { roots: number; epoch: number; groups: Group[] }>()

/** A page `PageRec.moved` may bound: a leaf — no coarser form stands for it, it stands for none,
 *  so no level of a cut reads another's bounds —, of a geometry no rewrite bounds. */
const boundable = (rec: PageRec) =>
  (rec.level ?? 0) === 0 && rec.parentError == null && !rec.drawSource?.dynamic

/** Whether a page of `pages` holds a box the waves bound (`PageRec.moved`). */
const holdsBox = (rec: PageRec) => !!rec.moved,
  holdsBoxes = (pages: readonly PageRec[]) => pages.some(holdsBox)

/** The page sets of `before` that are none of `now`'s: no frame bounds them any more, so the boxes
 *  the waves held on them are given back (`releasePageBoxes`), over the placements drawing them now
 *  (`byPages`). Only those sets: a rewritten geometry's pages hold boxes of their own. */
function releaseDropped(
  rt: WebgpuPagesRuntime,
  before: readonly Group[],
  now: readonly Group[],
  byPages: ReadonlyMap<readonly PageRec[], number[]>,
) {
  const kept = new Set(now.map((group) => group.pages))
  for (const { pages } of before) {
    const ranks = byPages.get(pages)
    if (!kept.has(pages) && ranks && holdsBoxes(pages)) releasePageBoxes(rt, ranks)
  }
}

/** The record sets of the layout's roots every placement of which the waves alone move, their pages
 *  all boundable: the sets `PageRec.moved` bounds for every placement that reads it. Found again
 *  when the roots are others: another count, or a compaction of their ranks — a set that no longer
 *  qualifies then gives its boxes back (`releaseDropped`). */
function groupsOf(rt: WebgpuPagesRuntime, deformation: SessionDeformation) {
  const { selectionRoots: roots, ranksEpoch: epoch } = rt.layout
  const { frame } = deformation,
    plan = plans.get(deformation)
  if (plan?.roots === roots.length && plan.epoch === epoch) return plan.groups
  const byPages = new Map<readonly PageRec[], number[]>()
  roots.forEach(({ pages }, i) => appendTo(byPages, pages, i))
  const groups: Group[] = []
  for (const [pages, ranks] of byPages)
    if (
      ranks.every((i) => {
        const entry = deformation.entryOf(i)
        return frame.bases[entry] && frame.wavesAlone(entry) !== undefined
      }) &&
      pages.every(boundable)
    )
      groups.push({
        pages,
        ranks,
        entries: Int32Array.from(ranks, deformation.entryOf),
        boxes: new Float64Array(pages.length * BOX_VALUES),
      })
  if (plan) releaseDropped(rt, plan.groups, groups, byPages)
  plans.set(deformation, { roots: roots.length, epoch, groups })
  return groups
}

/** Whether a placement of `group` holds a record written anew this frame (`frame.dirty`). */
function written({ entries }: Group, dirty: Uint8Array) {
  for (let n = 0; n < entries.length; n++) if (dirty[entries[n]]) return true
  return false
}

/** Writes `group`'s boxes, the union over its placements; false when a pose bounds nothing. */
function writeGroup(
  group: Group,
  deformation: SessionDeformation,
  roots: { world: { elements: ArrayLike<number> }; pages: readonly PageRec[] }[],
) {
  const { ranks, boxes } = group
  for (let n = 0; n < ranks.length; n++) {
    const { world: placed, pages } = roots[ranks[n]],
      e = placed.elements,
      { frame } = deformation,
      entry = deformation.entryOf(ranks[n]),
      model = frame.wavesAlone(entry) ?? null,
      count = frame.drawnWaves(entry),
      inverse = model ? frame.waveInverse(entry, e) : e
    for (let k = 0, at = 0; k < pages.length; k++, at += BOX_VALUES) {
      if (!pageBox(pages[k], e, inverse, model, count)) return false
      if (n) boxUnionBox(boxes, at, local)
      else boxes.set(local, at)
    }
  }
  return true
}

/**
 * THE PAGES THE WAVES CARRY: each page of a record set whose every placement the waves
 * alone move is bounded where its vertices are this frame, as a rewritten dynamic page is
 * (`PageRec.moved`) — its shadow sphere, its occlusion corners, its transparent corners —,
 * not by its rest box grown on every side by the crest of every wave: a sea's pages, tall by a
 * wave's height where they stand, bound the shadow pages they colour. The placements sharing the
 * records — the rows of one batch, parked ones too — take the union of theirs; a page drawn at
 * rest takes its own box. Records none of them wrote anew this frame (`frame.dirty`: no wave, pose
 * or rest moved) keep their boxes: where `moved` says no record was, no group is read. The plan is
 * found first even then, as the records it sees are those of the frame the roots changed. Any other
 * record set — a joint, a target or a soft source among its sources, a page of a coarser level or of
 * a rewritten geometry — keeps its rest box grown by its reach, and so does one a pose bounds nothing
 * for.
 */
export function updateWavePages(
  rt: WebgpuPagesRuntime,
  deformation: SessionDeformation,
  moved: boolean,
) {
  const roots = rt.layout.selectionRoots
  const groups = groupsOf(rt, deformation)
  if (!moved) return
  const { dirty } = deformation.frame
  for (const group of groups) {
    if (!written(group, dirty)) continue
    if (writeGroup(group, deformation, roots)) holdPageBoxes(rt, group.ranks, group.boxes)
    else releasePageBoxes(rt, group.ranks)
  }
}

/** The boxes the waves held on the pages of `deformation`'s record sets given back
 *  (`releasePageBoxes`): each set whose pages hold one is bounded by its rest box again, its rows
 *  sent again — the deformation stopped (`restDeformation`), after which no frame bounds them. */
export function releaseWavePages(rt: WebgpuPagesRuntime, deformation: SessionDeformation) {
  for (const group of groupsOf(rt, deformation))
    if (holdsBoxes(group.pages)) releasePageBoxes(rt, group.ranks)
}
