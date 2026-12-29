import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { adoptAppended, createSessionCut } from '../../frame/prepare/cut.ts'
import {
  dagRootCounts,
  OPEN_ROOM,
  placementRoom,
  type DagCapacity,
} from '../../geometry/dag/pack/packCapacity.ts'
import type { ClusterRoot, PageRec } from '../../geometry/selection/types.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { gpuDeviceLedgerOf } from '../../gpu/core/deviceLedger.ts'
import { lacksWorldRows } from '../../frame/prepare/worldRoot.ts'
import { seatSteps } from '../../frame/prepare/worldSeats.ts'
import { runInSlices } from '../../frame/scheduling.ts'
import type { GrowthInFlight } from './webgpuGrowth.ts'
import { stopped } from '../../frame/io/lost.ts'
import { reportUncaught } from '../../session/thrown.ts'
import { compactionOf } from '../ranks/compactSession.ts'
import { growing } from './growthOf.ts'
import { dropLeaving } from './leavingRoots.ts'

/** THE GROWN CUT STARTED (`webgpuGrowth.ts`), at frame entry: the roots appended in place into a
 *  cut's room — the running one's, or one made beside it for fewer roots —, which join that very
 *  image, or a cut over every root made beside the running one, which a later swap adopts
 *  (`../webgpuGrownCut.ts`); made as a join lands when the running cut's room cannot take it
 *  (`cutAhead`). A cut made beside packs none of the roots let go for good (`ClusterRoot.left`): its
 *  adoption lets their ranks go (`../ranks/compactSession.ts`), so the tables a rank names hold the
 *  roots that stay and the room the cut keeps for them, whatever joined and left before. */

/** The roots let go for good the session's ranks hold at least before a cut is made beside the
 *  running one to let them go, however few roots stay: a few ranks held cost less than a cut. */
const LEFT_ROOTS_MIN = 64

/** @internal The rule `compactionDue` reads: the roots let go for good asked at least (`leftMin`,
 *  `LEFT_ROOTS_MIN`), and per root that stays (`perKept`, one). The engine never changes it; the
 *  content churn proof measures other values of it, its memory against its frames, and puts it back. */
export const compactionRule = { leftMin: LEFT_ROOTS_MIN, perKept: 1 }

/** Whether the roots let go for good that the session's ranks still hold (`rootsLeft`) number at
 *  least those that stay, and `LEFT_ROOTS_MIN` (`compactionRule`): a cut made beside the running
 *  one, no root joining, lets them go (`makeCut`) — the tables a rank names hold at most twice the
 *  roots that stay and `LEFT_ROOTS_MIN` more, however many joined and left. Once the device refused
 *  such a cut, not before `LEFT_ROOTS_MIN` more are let go than it was asked at
 *  (`GrowthInFlight.refusedLeft`): a root let go one at a time asks no whole cut each.
 *  @internal */
export function compactionDue({ layout, growth }: Pick<WebgpuPagesRuntime, 'layout' | 'growth'>) {
  const left = layout.rootsLeft,
    refused = growth?.refusedLeft,
    kept = layout.selectionRoots.length - left
  return (
    left >= Math.max(kept * compactionRule.perKept, compactionRule.leftMin) &&
    (refused === undefined || left >= refused + compactionRule.leftMin)
  )
}

/** The roots, or the pages, that stay for each let go for good past which a cut made beside for another cause — its room short — keeps the
 *  ranks as they are: a compaction reads every root that stays again in one image, which a few ranks held never pay. */
const KEPT_PER_LEFT = 128

/** Whether a cut made beside the running one lets the session's ranks go of the roots let go for good: always in a small
 *  session, in a large one once enough of them, or of their pages, left (`KEPT_PER_LEFT`). */
function compactionWorth({
  rootsLeft,
  selectionRoots,
}: Pick<WebgpuPagesRuntime['layout'], 'rootsLeft' | 'selectionRoots'>) {
  if (rootsLeft * KEPT_PER_LEFT >= selectionRoots.length - rootsLeft) return true
  if (!rootsLeft) return false
  let gone = 0,
    stay = 0
  for (const { left, pages } of selectionRoots)
    if (left) gone += pages.length
    else stay += pages.length
  return gone * KEPT_PER_LEFT >= stay
}

/** At frame entry: the roots the growths since the last image brought, appended in place into the
 *  room of a cut made beside the running one for fewer roots (`takenBeside`), or of the running
 *  one, or a cut over every root made beside it at a grown capacity — one asked too where the
 *  roots let go for good come to outnumber those that stay (`compactionDue`). True when they wait
 *  in a cut's room for this image's adoption (`adoptGrownCut`). */
export function startGrownCut(rt: WebgpuPagesRuntime) {
  // Those left may fit where the device refused them beside those that left.
  if (dropLeaving(rt)) rt.growth!.asked = true
  const due = compactionDue(rt)
  if (due) growing(rt)
  const growth = rt.growth
  if (!growth || (!growth.asked && !due)) return false
  const cut = rt.run.gpuSelection
  // A list growing between two frames takes no root: asked again at the next frame entry, rather
  // than a whole cut packed for a growth that ends within a frame or two. Nor while a cut is made
  // beside it: one cut is made at a time, the roots that came meanwhile asked once it landed — a
  // stream of sources joining over many images never holds the tables of several cuts at once.
  if (cut?.growing || growth.making) return false
  growth.asked = false
  const added = growth.roots.slice(growth.appended),
    starved = growth.starved
  growth.starved = undefined
  // A cut that cannot take the groups above its instances' roots — short of nodes for them, or its
  // leaves holding no ball — takes none in place: another is made, that can.
  if (!starved && takenBeside(rt, growth)) return true
  // Copies alone bring no root: the running cut holds what they join — unless its ranks are to be
  // let go of the roots let go for good, a chain of cells is to be followed that it was not packed
  // with, which a cut made beside does.
  const beside = starved || due || lacksWorldRows(rt.context, cut)
  if (cut && !beside && (!added.length || cut.appendRoots(added))) {
    // Their words and worlds the rows', as an adoption writes them; the worlds the host sends hold
    // theirs at once, at their ranks.
    adoptAppended(rt, cut, added, rt.layout.selectionRoots.length + growth.appended)
    growth.appended = growth.roots.length
    // One landed beside it, unadopted, is for fewer roots: released.
    dropLanded(rt, growth)
    const roots = rt.layout.selectionRoots.length + growth.roots.length
    growth.ready = { cut, roots, inPlace: true }
    return true
  }
  growth.making = makeCut(rt, growth).finally(() => (growth.making = undefined))
  return false
}

/**
 * Between two frames, as the roots of a join land (`../append/webgpuAppend.ts`, `joinCatalogued`):
 * when the running cut cannot take those waiting in place, the cut over every root is made now
 * rather than at the next frame's entry, which adopts it with them (`takenBeside`) — a join that
 * outgrows the room draws in the image that follows it, as any other. One cut is made at a time:
 * a join that lands while one is made waits for it, and that frame's entry takes its roots into
 * its room. One whose roots the running cut's room holds while its lists grow waits for their
 * growth (`GpuSelection.growing`), which takes no root (`startGrownCut`): the entry after it takes
 * them. Returns what it waits for — the cut in the making, the lists' growth, which never rejects:
 * its failure is not the join's —, if any.
 */
export function cutAhead(rt: WebgpuPagesRuntime) {
  const growth = rt.growth,
    cut = rt.run.gpuSelection
  if (!growth || growth.making || !cut || stopped(rt)) return growth?.making
  dropLeaving(rt)
  const added = growth.roots.slice(growth.appended)
  const lacking = lacksWorldRows(rt.context, cut)
  if (!added.length && !lacking) return undefined
  if (!lacking && cut.fitsRoots(added)) return cut.growing
  growth.making = makeCut(rt, growth).finally(() => (growth.making = undefined))
  return growth.making
}

/** The session's roots the cut `ready` holds: those its compaction keeps, where it let any go for
 *  good (`map`), every one otherwise. */
export const heldBy = (
  rt: Pick<WebgpuPagesRuntime, 'layout'>,
  ready: NonNullable<GrowthInFlight['ready']>,
) => ready.map?.roots.kept ?? rt.layout.selectionRoots.length

/** The cut made beside the running one, landed for fewer roots than wait now — those that came
 *  while it was made, or none, the cut an empty session opens with (`../../frame/prepare/cut.ts`)
 *  —, takes the rest into its room in place: its swap adopts it at once, nothing made again. */
function takenBeside(rt: WebgpuPagesRuntime, growth: GrowthInFlight) {
  if (growth.spare && !rt.run.gpuSelection) {
    growth.ready = { cut: growth.spare, roots: 0 }
    growth.spare = undefined
  }
  const { ready } = growth
  if (!ready || ready.inPlace || lacksWorldRows(rt.context, ready.cut)) return false
  const roots = heldBy(rt, ready) + growth.roots.length,
    missing = roots - ready.roots
  // The roots it lacks are the last that came: it packed every one before them.
  if (missing < 0 || (missing > 0 && !ready.cut.appendRoots(growth.roots.slice(-missing))))
    return false
  ready.roots = roots
  return true
}

/** The rooms a cut made beside is asked at, one after the other while the device refuses it: `times`
 *  the pages and placements of the roots it keeps. The room kept for the primitives, sources and
 *  joins to come (`ahead`) is an advance, not a need, and so is the double: a world of 48 000
 *  copies fits at its own size where its double does not (#1606). */
const ROOMS = [
  { times: 2, ahead: true },
  { times: 2, ahead: false },
  { times: 1.25, ahead: false },
  { times: 1, ahead: false },
]

/** The share of the bytes held at a refusal under which the device is asked the room again. */
const FREED = 3 / 4

/** The capacity a cut over `roots` is packed at in the room `times`, `ahead` (`ROOMS`): so many
 *  times the pages and placements of the session's roots it keeps, `kept`, and those of `roots` at
 *  least — a root let go for good holds none, but the few a cut keeps (`compactionWorth`) —, nodes in the pages' proportion, and room for the
 *  primitives and sources later growths bring (`ahead`); the placements kept, which the tree's rule
 *  reads (`DagCapacity.held`). `ahead`, an open's room (`OPEN_ROOM`) at least
 *  (`placementRoom`): each join after it takes groups of its own, so a room of twice a few
 *  placements would hold one. */
function grownCutCapacity(
  kept: readonly ClusterRoot<PageRec>[],
  roots: readonly ClusterRoot<PageRec>[],
  { times, ahead }: (typeof ROOMS)[number],
) {
  const needed = dagRootCounts(roots),
    // A batch far larger than the session fills the double of what it kept: the next root would ask a whole cut again.
    past = ahead ? OPEN_ROOM.pages : 0,
    held = kept.length,
    room = (count: number, least: number) => Math.max(least, Math.ceil(count * times)),
    pages = room(
      kept.reduce((count, root) => count + root.pages.length, 0),
      needed.pages + past,
    ),
    worlds = room(held, needed.worlds)
  return {
    pages,
    nodes: Math.max(
      ceilDiv(needed.nodes * pages, Math.max(1, needed.pages)),
      needed.nodes + 2 * past,
    ),
    worlds: ahead ? Math.max(worlds, placementRoom(roots)) : worlds,
    past,
    levels: ahead ? OPEN_ROOM.levels : undefined,
    ahead,
    held,
  }
}

/** The cut made beside the running one, landed and never adopted, released — not one over the
 *  roots `asked` counts, `held` of the session's, which is the cut asked: the one place a ready cut
 *  is let go before its adoption. */
function dropLanded(
  rt: WebgpuPagesRuntime,
  growth: GrowthInFlight,
  asked?: { held: number; roots: number },
) {
  const { ready } = growth
  if (!ready || ready.inPlace) return
  if (asked && ready.roots === asked.roots && heldBy(rt, ready) === asked.held) return
  ready.cut.dispose()
  growth.ready = undefined
}

/** The scene's roots no longer fit a cut this device holds: as an open would be, it is
 *  `refused`, as the `error` thrown says.
 *  The running cut goes on and the roots wait parked, as for any content the session cannot take:
 *  said by name by the owner (`onContentRefused`), never a lost device. */
function tellRefused(
  rt: WebgpuPagesRuntime,
  growth: GrowthInFlight,
  refused?: string,
  error?: unknown,
) {
  const cause = error === undefined ? refused : `${refused}: ${String(error)}`
  growth.asked = false
  // Nor is a cut asked again to let the roots let go for good go until more of them are.
  growth.refusedLeft = rt.layout.rootsLeft
  try {
    rt.context.onContentRefused?.(
      'the rows the scene gained',
      `the device refused the cut over them (${cause})`,
    )
  } catch (thrown) {
    // The app's own, no failure of the join whose roots wait (`cutAhead`).
    reportUncaught("A content refusal's callback threw; the running cut goes on", thrown)
  }
}

/** The cut over `roots`, `kept` before those that wait, in the first of the rooms (`ROOMS`) the device grants. */
async function cutFor(
  rt: WebgpuPagesRuntime,
  growth: GrowthInFlight,
  kept: ClusterRoot<PageRec>[],
  roots: ClusterRoot<PageRec>[],
) {
  const make = (capacity: DagCapacity) =>
    createSessionCut(rt, rt.gpu.device!, roots, capacity)
      .then((result) => ({ ...result, error: undefined as unknown }))
      .catch((failure: unknown) => ({ cut: undefined, refused: 'creation failed', error: failure }))
  const bytesHeld = () => gpuDeviceLedgerOf(rt.gpu.device)?.bytes ?? 0
  // Refused for good, a room would leave every later join a whole cut of its own.
  if (growth.refusedRoom && bytesHeld() < growth.refusedRoom.bytes * FREED)
    growth.refusedRoom = undefined
  let attempt: Partial<Awaited<ReturnType<typeof make>>> = {}
  for (const [k, room] of ROOMS.entries()) {
    const capacity = grownCutCapacity(kept, roots, room)
    // A room the device refused is not asked again; the last, the roots' own, always is.
    if (k < ROOMS.length - 1 && capacity.pages >= (growth.refusedRoom?.pages ?? Infinity)) continue
    attempt = await make(capacity)
    if (attempt.cut || stopped(rt)) break
    if (!room.ahead) growth.refusedRoom = { pages: capacity.pages, bytes: bytesHeld() }
  }
  return attempt
}

/** The GPU cut over the session's roots but those let go for good — where it `compacts` — and those waiting, made beside
 *  the running one, one at a time (`growth.making`): it takes the pool's residency at the swap
 *  (`../webgpuGrownCut.ts`), which lets the ranks of the roots it left out go. */
async function makeCut(
  rt: WebgpuPagesRuntime,
  growth: GrowthInFlight,
  // Refused a room by the device, a cut lets go of all it can.
  compacts = !!growth.refusedRoom || compactionWorth(rt.layout),
): Promise<void> {
  // One landed over roots let go since goes first: they leave the wait before this one packs it.
  if (growth.leaving) dropLanded(rt, growth)
  dropLeaving(rt)
  const kept = rt.layout.selectionRoots.filter((root) => !compacts || !root.left),
    roots = [...kept, ...growth.roots]
  // A cut made for other roots, landed but never adopted, is no cut this one can wait for: its
  // tables are released before this one's are asked.
  dropLanded(rt, growth, { held: kept.length, roots: roots.length })
  const { cut, refused, error } = await cutFor(rt, growth, kept, roots)
  // The loaded cells' actors take its slots before it takes its place, between the images the running
  // one draws: its adoption seats those of the cells that moved since alone (`adoptCut`).
  if (cut && !stopped(rt)) await runInSlices(seatSteps(rt.context, cut))
  if (stopped(rt)) return cut?.dispose()
  // A cut that kept the roots let go for good is asked again without them.
  if (!cut && !compacts && rt.layout.rootsLeft) return makeCut(rt, growth, true)
  if (!cut) return tellRefused(rt, growth, refused, error)
  // Ready for its adoption at once: the kernels its tree binds are started by each frame's entry
  // (`startRootPasses`), never waited for. Until both landed it fits nothing, its tree keeping its
  // open boxes, which no plane rejects: the image that adopts it draws the new roots exact and waits
  // on no compile — a group that widens the leaves of an awake tree included (`askNodeRoom`). The
  // running cut that took roots in place stays the session's until this one replaces it.
  dropLanded(rt, growth)
  // The device holds a cut again: the roots let go are let go at the count that asks it.
  growth.refusedLeft = undefined
  growth.ready = { cut, roots: roots.length, map: compactionFor(rt, roots) }
}

/** The ranks the adoption of a cut packed over `roots` gives the session's, where it lets any go:
 *  those of `roots` the session holds stay in their order — those a cut adopted while it was made
 *  took among them —, every other leaves (`compactionOf`); none where every one stays, as where
 *  the session holds no root let go for good (`rootsLeft`): the cut packed every other. */
function compactionFor(rt: WebgpuPagesRuntime, roots: readonly ClusterRoot<PageRec>[]) {
  if (!rt.layout.rootsLeft) return undefined
  const map = compactionOf(rt, new Set(roots))
  return map.roots.kept < map.roots.before ? map : undefined
}
