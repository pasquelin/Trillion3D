import { BOX_VALUES, boxUnionBox } from '../../../../math/src/geometry/box.ts'
import { encloseTransform, ROUND, widenBox } from '../../../../math/src/geometry/boxEnclosure.ts'
import { sameMatrixBits } from '../../../../math/src/matrix/matrixElements.ts'
import { appendTo } from '../../../../math/src/sequence/counts.ts'
import { boxDisplacement, type Waves } from '../../../../sdk-core/src/fluids/waves.ts'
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

/** What a group holds from its first write (`writeGroup`): its pages' boxes, page `k`'s at
 *  `k · BOX_VALUES` of `boxes`, and its placements' rest boxes in the world (`carry`), page `k` of
 *  placement `n` at `(n · pages + k) · BOX_VALUES` of `rested`, the pose that carried them at `16n`
 *  of `poses`, the pages it carried in `carried[n]` (-1 before any). */
type Held = { boxes: Float64Array; rested: Float64Array; poses: Float64Array; carried: Int32Array }

/** What a group of `placements` placements of `pages` pages holds before any is carried. */
const heldFor = (placements: number, pages: number): Held => ({
  boxes: new Float64Array(pages * BOX_VALUES),
  rested: new Float64Array(placements * pages * BOX_VALUES),
  poses: new Float64Array(placements * 16),
  carried: new Int32Array(placements).fill(-1),
})
/** What a group holds before its first write: room for no placement. */
const NONE = heldFor(0, 0)

/** One record set the waves alone bound: its pages, every placement drawing them, their records (a
 *  root's never changes once it joined), and what it holds (`held`): made at its first write and
 *  again where more placements draw it than it has room for, handed on as it is to the group of the
 *  same pages a plan finds again (`heldOf`). */
type Group = {
  pages: readonly PageRec[]
  ranks: number[]
  entries: Int32Array
  held: Held
}

/** Placement `n` of `group`'s rest boxes carried to the world by its pose `e` with the GPU's
 *  float32 error (`encloseTransform`), page after page up to the first it bounds nothing for: again
 *  only when a number of the pose its slot held moved, a zero's sign included (`sameMatrixBits`) —
 *  the pages' rest boxes are the cooked records', and what a group holds its pages' (`heldOf`). */
function carry(group: Group, n: number, e: ArrayLike<number>) {
  const { pages } = group,
    { rested, poses, carried } = group.held
  if (carried[n] >= 0 && sameMatrixBits(poses, e, n * 16)) return
  poses.set(e, n * 16)
  let k = 0
  for (; k < pages.length; k++) {
    rest.set(pages[k].min, 0)
    rest.set(pages[k].max, 3)
    if (!encloseTransform(world, rest, e, error)) break
    rested.set(world, (n * pages.length + k) * BOX_VALUES)
  }
  carried[n] = k
}

/** Writes into `local` the box of page `k` of placement `n` of `group` (`inverse` its pose's
 *  inverse), in its frame, where the first `count` of `model`'s waves carry its vertices — its own
 *  box with none: its rest box carried to the world (`carry`), grown by the displacement box of its
 *  rectangle (`boxDisplacement`), by the float32 waves' error and the sum's rounding (`widenBox`),
 *  then carried back the same way. False when a transform bounds nothing (a singular or non-finite
 *  pose). */
function pageBox(
  group: Group,
  n: number,
  k: number,
  inverse: ArrayLike<number>,
  model: Waves | null,
  count: number,
) {
  const { pages } = group
  if (!model) {
    rest.set(pages[k].min, 0)
    rest.set(pages[k].max, 3)
    return (local.set(rest), true)
  }
  const { rested, carried } = group.held
  if (k >= carried[n]) return false
  const at = (n * pages.length + k) * BOX_VALUES
  boxDisplacement(model, rested, at, shift, count)
  for (let c = 0; c < 6; c++) world[c] = rested[at + c] + shift[c]
  widenBox(world, waveSlack(model, count, world))
  return encloseTransform(local, world, inverse, error)
}

/** The groups of a session's deformation (`frame`), found once for its roots: their count and
 *  which roots they were (`ranksEpoch`, which a compaction of their ranks moves). */
const plans = new WeakMap<SessionDeformation, { roots: number; epoch: number; groups: Group[] }>()

/** What the group of `pages` of the plan before (`before`) held, its carried rest boxes with it —
 *  the same pages' carried by the poses its slots hold —, or nothing (`NONE`). Sought from `at`,
 *  where it stands while both plans list the groups in their roots' order. */
function heldOf(before: readonly Group[], at: number, pages: readonly PageRec[]) {
  for (let g = 0; g < before.length; g++) {
    const was = before[(at + g) % before.length]
    if (was.pages === pages) return was.held
  }
  return NONE
}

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
        held: plan ? heldOf(plan.groups, groups.length, pages) : NONE,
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

/** Writes `group`'s boxes, the union over its placements — the pages they share, the group's —,
 *  into what it holds, made where it holds room for fewer; false when a pose bounds nothing. */
function writeGroup(
  group: Group,
  deformation: SessionDeformation,
  roots: { world: { elements: ArrayLike<number> } }[],
) {
  const { ranks, pages } = group
  if (group.held.carried.length < ranks.length) group.held = heldFor(ranks.length, pages.length)
  const { boxes } = group.held
  for (let n = 0; n < ranks.length; n++) {
    const e = roots[ranks[n]].world.elements,
      { frame } = deformation,
      entry = deformation.entryOf(ranks[n]),
      model = frame.wavesAlone(entry) ?? null,
      count = frame.drawnWaves(entry),
      inverse = model ? frame.waveInverse(entry, e) : e
    if (model) carry(group, n, e)
    for (let k = 0, at = 0; k < pages.length; k++, at += BOX_VALUES) {
      if (!pageBox(group, n, k, inverse, model, count)) return false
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
 * for. A placement's rest boxes are carried to the world again only where the slot it takes in
 * what its group holds held another pose — its own moved, or a plan found again gave it another's
 * slot — or its group outgrew the room it held (`carry`).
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
    if (writeGroup(group, deformation, roots)) holdPageBoxes(rt, group.ranks, group.held.boxes)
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
