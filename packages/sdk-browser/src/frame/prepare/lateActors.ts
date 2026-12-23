/**
 * AN HLOD ACTOR'S RECORDS COME WITH ITS CELL AND GO WITH IT. A world opened on its index
 * (`../../geometry/hlod/worldIndexed.ts`) packs each actor with records without a page; what its
 * cell's head brings joins the session as a source's pages do, between two images, and before the
 * cell counts as holding its actor (`HeadArrival`): the catalogue (`growCatalogue`), the pool
 * (`growWebgpuPagePool`), then the cut, which may seat it from then on (`LateActor.made`). Its
 * surfaces are the open's (`wornRoots`): no program, no texture and no transparent item is made for it.
 *
 * It goes once no hold keeps its cell's head, its slot is free and nothing the residency keeps names a
 * page of it: a request, a drawn cut or a read on its way still does a few images after the cell was
 * let go. Its pages leave the pool, the cover and the catalogue as a released source's
 * (`letPagesGo`), then its head with the session's own keep of it. The keys and the request ranks
 * its pages had come back once as many records left as stay (`giveBackRanks`): a world crossed costs
 * what is held, never what was met.
 */
import type { ClusterRoot, PageRec } from '../../geometry/selection/types.ts'
import type { WorldRootsHold } from '../../geometry/hlod/worldRoots.ts'
import { blankPages, lateRecords } from '../../geometry/hlod/worldRecords.ts'
import type { LateActor } from '../../geometry/dag/types.ts'
import type { GrownPages } from '../../geometry/pages/pool/index.ts'
import { hasPage } from '../../geometry/rows/page/pageSlots.ts'
import { layLateBlend } from '../../blend/lateBlend.ts'
import { shut } from '../../placement/growth/growthOf.ts'
import { letPagesGo } from '../../placement/append/webgpuRelease.ts'
import { compactCatalogue } from '../../placement/ranks/compactCatalogue.ts'
import { giveBackKeys } from '../../placement/ranks/compactKeys.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import { appendTo } from '../../../../math/src/sequence/counts.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { offsetsMoved } from '../render/offsetReach.ts'
import { growWebgpuPagePool } from '../io/memory.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { catalogueRefusal, growCatalogue, leaveCatalogue } from './catalogueGrowth.ts'
import { blendedPageCountOf } from './layout.ts'
import { heldCoverOf } from './heldCover.ts'

type LateRoot = ClusterRoot<PageRec> & {
  hlod: NonNullable<ClusterRoot<PageRec>['hlod']> & { late: LateActor }
}
/** What a session follows of the actors of its world that come late. */
type Following = {
  hold: WorldRootsHold
  /** Each such actor's roots, by cell, of the first `scanned` roots of the session at the compaction
   *  `epoch` of their ranks. */
  rootsOf: Map<number, LateRoot[]>
  scanned: number
  epoch: number
  /** The cells to look at again at the next image's entry: a head came, or a hold went. */
  asked: Set<number>
  /** The actors on their way into the pool, and what lets go of each head the session keeps. */
  joining: Map<number, Promise<void>>
  keeps: Map<number, () => void>
  /** Why the session could not take each actor it refused: what every hold of its cell fails by till
   *  the last goes. */
  refused: Map<number, unknown>
  /** What the pool is yet to be drawn for, of each actor whose records are in and whose pool the
   *  device refused: the next hold asks it again. */
  homeless: Map<number, GrownPages>
  /** Whether roots of the world may still come: it joins a session that runs. */
  coming: () => boolean
  /** What the transparent pass has yet to lay: the blended pages that came, none where some only
   *  left; undefined where it draws what the actors have. */
  unlaid?: PageRec[]
  /** The records that left since the catalogue was last compacted. */
  left: number
  /** The bytes of the world's records read as the session's first image began, none before it. */
  readAtOpen?: number
}

/** The records that leave before the ranks they had are given back, at least. */
const LEFT_RECORDS_MIN = 4096

const followings = new WeakMap<object, Following>()

/** The bytes of its world's records `rt` had read as its first image began (`Following.readAtOpen`). */
export const graphReadAtOpen = (rt: Pick<WebgpuPagesRuntime, 'run'>) =>
  followings.get(rt.run)?.readAtOpen

const isLate = (root: ClusterRoot<PageRec>): root is LateRoot => !!root.hlod?.late

/** The roots of one actor: those the session ranks, and those a growth brought that wait to join;
 *  the first of them all, whose records the others share. */
type ActorRoots = { ranked: readonly LateRoot[]; waiting: readonly LateRoot[]; first: LateRoot }

/** The session's roots not walked yet, once each: an actor whose root came is looked at where its cell
 *  asks for it, or where it is in — its cell may have been let go while its world joined. */
function scan(rt: WebgpuPagesRuntime, f: Following) {
  const { selectionRoots, ranksEpoch } = rt.layout
  if (f.epoch !== ranksEpoch) {
    f.rootsOf.clear()
    f.scanned = 0
    f.epoch = ranksEpoch
  }
  for (; f.scanned < selectionRoots.length; f.scanned++) {
    const root = selectionRoots[f.scanned]
    if (!isLate(root)) continue
    const { cell, late } = root.hlod
    appendTo(f.rootsOf, cell, root)
    if (late.made || f.hold.wantsHead(cell)) f.asked.add(cell)
  }
}

/** The roots of `cell`'s actor, none while the session holds no root of it. */
function rootsOf(rt: WebgpuPagesRuntime, f: Following, cell: number): ActorRoots | undefined {
  scan(rt, f)
  const ranked = f.rootsOf.get(cell) ?? [],
    waiting = (rt.growth?.roots ?? []).filter(
      (root): root is LateRoot => isLate(root) && root.hlod.cell === cell,
    ),
    first = ranked[0] ?? waiting[0]
  return first && { ranked, waiting, first }
}

/** The actor's roots read `pages` from now on, in every table made of the pages they had. */
function repage(
  rt: WebgpuPagesRuntime,
  { ranked, waiting, first }: ActorRoots,
  pages: PageRec[],
  mixed: boolean | undefined,
) {
  const { layout } = rt,
    was = first.pages
  layout.blendedPageCount -= blendedPageCountOf(ranked)
  for (const root of [...ranked, ...waiting]) Object.assign(root, { pages, mixed })
  layout.blendedPageCount += blendedPageCountOf(ranked)
  layout.clusters.instances.replace(was, pages)
  rt.setup.requestsRevision++
  offsetsMoved(rt, was)
  offsetsMoved(rt, pages)
}

/** The rows of the actor's packed pages in the host's rank table follow its records, once these hold
 *  their request ranks: once for all its placements where the table is laid out whole. */
function rerank(rt: WebgpuPagesRuntime, { ranked }: ActorRoots) {
  for (const { packedBase, pages } of ranked)
    if (rt.setup.hostRanks.repage(packedBase!, pages.length)) return
}

/** The transparent pass lays the actors' pages again before the next image: `came` among them. */
function unlay(f: Following, pages: readonly PageRec[], came: boolean) {
  const blended = pages.filter((page) => page.transparent)
  if (!blended.length) return
  f.unlaid ??= []
  if (came) appendAll(f.unlaid, blended)
}

/** The session's own keep of `cell`'s head, in now, and its end. */
function keepHead({ hold, keeps }: Following, cell: number) {
  if (!keeps.has(cell)) keeps.set(cell, hold.keepHead(cell)!)
}
function dropHead({ keeps }: Following, cell: number) {
  keeps.get(cell)?.()
  keeps.delete(cell)
}

/** The records of `cell`'s actor in the catalogue, and what the pool must be drawn for to house
 *  them. Thrown where the catalogue cannot hold them. */
function bring(rt: WebgpuPagesRuntime, { hold }: Following, cell: number, roots: ActorRoots) {
  const { first } = roots,
    { hlod, pages: blank } = first
  const { pages, mixed, made } = lateRecords(
    hold.dag!,
    hlod,
    hold.surfaces,
    blank[0].renderOrder ?? 0,
  )
  const refusal = catalogueRefusal(rt, pages)
  if (refusal) throw new Error(`HLOD_ACTOR_REFUSED: cell ${cell}, ${refusal}`)
  repage(rt, roots, pages, mixed)
  const { grown } = growCatalogue(rt, { allPages: pages, roots: [first] })
  rerank(rt, roots)
  return { pages, made, grown }
}

/** The actor of `cell` joins the session, its head in: its records in the catalogue at once, their
 *  homes in the pool next, then what the cut reads of them. Thrown where the session cannot take
 *  them: its cell's hold fails for good, as one whose bytes are refused does. One whose records are
 *  in since a pool refused asks the pool alone. */
async function join(rt: WebgpuPagesRuntime, f: Following, cell: number, roots: ActorRoots) {
  const { hold, homeless } = f
  keepHead(f, cell)
  const asked = homeless.get(cell),
    brought = asked ? undefined : bring(rt, f, cell, roots),
    grown = asked ?? brought!.grown
  let cause: unknown
  const taken = await growWebgpuPagePool(rt, grown).catch((error) => ((cause = error), false))
  if (shut(rt)) return
  if (brought) {
    // The roots that joined while the pool grew read the same records: they were cloned from these.
    roots.first.hlod.late.made = brought.made
    unlay(f, brought.pages, true)
    heldCoverOf(rt)?.take(brought.pages)
  }
  if (!taken) {
    homeless.set(cell, grown)
    throw new Error(`HLOD_ACTOR_REFUSED: cell ${cell}, the device refused the page pool`, { cause })
  }
  homeless.delete(cell)
  if (hold.holdsCell(cell)) rt.run.gpuSelection?.seats?.hold(cell)
  rt.run.gate.resourcesChanged(CAUSE.worldCover)
}

/** Whether anything still names a page of `pages`: the cover, a request, a cut drawn or a read on its
 *  way. A page the pool keeps that nothing asks any more is no name: it is let go. */
function named(rt: WebgpuPagesRuntime, pages: readonly PageRec[]) {
  const { tracking, bootstrapKey } = rt.setup,
    { residencySets: sets, residency } = rt.services,
    { wanted, keep, units } = tracking
  return pages.some((page) => {
    if (!hasPage(page)) return false
    const key = tracking.keyOf(page)
    return (
      bootstrapKey.holders[key] > 0 ||
      wanted.has(key) ||
      keep.has(key) ||
      sets.requests(key) ||
      sets.coverEntering.has(key) ||
      sets.coverLeaving.has(key) ||
      residency.asks(units.of(key), key)
    )
  })
}

/** `cell`'s actor leaves the session: false while something still reads its records. A cut being made
 *  beside may have seated it: it stays until that cut is the session's. */
function leave(rt: WebgpuPagesRuntime, f: Following, cell: number, roots: ActorRoots) {
  const { first } = roots,
    { pages, hlod } = first,
    { growth } = rt
  if (growth?.making || growth?.ready || rt.run.gpuSelection?.seats?.holds(cell)) return false
  if (named(rt, pages)) return false
  const order = pages[0].renderOrder ?? 0
  repage(rt, roots, blankPages(pages.length, f.hold.surfaces[0], order), undefined)
  hlod.late.made = undefined
  unlay(f, pages, false)
  heldCoverOf(rt)?.leave(pages)
  leaveCatalogue(rt, pages)
  letPagesGo(rt, [{ ...first, pages }], false, false)
  rerank(rt, roots)
  dropHead(f, cell)
  f.homeless.delete(cell)
  f.left += pages.length
  return true
}

/** The catalogue without the records that left, their keys and their request ranks given back: once
 *  as many left as stay, so each record that joins pays for one walked. */
function giveBackRanks(rt: WebgpuPagesRuntime, f: Following) {
  if (f.left < Math.max(LEFT_RECORDS_MIN, rt.setup.allPages.length - f.left)) return
  f.left = 0
  compactCatalogue(rt)
  giveBackKeys(rt)
}

/** `cell`'s actor joins where a hold keeps its head and it is out, and leaves where none does and it
 *  is in. Whether it stands as its holds ask: false for one to look at again. */
function settle(rt: WebgpuPagesRuntime, f: Following, cell: number) {
  const roots = rootsOf(rt, f, cell),
    wanted = f.hold.wantsHead(cell)
  // An actor without a root — of no cluster, of a world the session cannot pack —, or whose root is
  // still to come: `scan` asks for it then, and its world's join reads its head till it ends.
  if (!roots) {
    if (wanted) return true
    if (f.coming()) return false
    dropHead(f, cell)
    return true
  }
  if (f.joining.has(cell)) return false
  const { made } = roots.first.hlod.late
  if (wanted) {
    // Its head stays past the last hold, till the session names its pages no more.
    if (made && f.hold.dag!.headIn!(cell)) keepHead(f, cell)
    if (waits(f, cell, roots) && !f.refused.has(cell) && f.hold.dag!.headIn!(cell))
      joined(rt, f, cell, roots).catch(() => undefined)
    return true
  }
  if (made) return leave(rt, f, cell, roots)
  dropHead(f, cell)
  return true
}

/** Whether `cell`'s actor is out, or in without its pages' homes: a hold has it join. */
const waits = (f: Following, cell: number, { first }: ActorRoots) =>
  !first.hlod.late.made || f.homeless.has(cell)

/** `join`, one at a time a cell, its refusal said once here. */
function joined(rt: WebgpuPagesRuntime, f: Following, cell: number, roots: ActorRoots) {
  const done = join(rt, f, cell, roots)
    .catch((error) => {
      rt.diag.diagnosticFailure('hlod-actor-refused', error)
      // Its last hold gone since: the next tries again.
      if (f.hold.wantsHead(cell)) f.refused.set(cell, error)
      throw error
    })
    .finally(() => {
      f.joining.delete(cell)
      f.asked.add(cell)
    })
  f.joining.set(cell, done)
  return done
}

/** The session takes the head of `cell`, which came: its cell holds its actor once it can draw it. One
 *  that draws nothing yet takes it at its first image's entry, the cell's actor waited for till then. */
function arrived(rt: WebgpuPagesRuntime, f: Following, cell: number) {
  const way = f.joining.get(cell)
  if (way) return way
  // Never thrown: the sessions told after this one hear of the head too.
  if (f.refused.has(cell)) return Promise.reject(f.refused.get(cell))
  const roots = rootsOf(rt, f, cell)
  if (roots && waits(f, cell, roots) && rt.run.gpuSelection && !shut(rt))
    return joined(rt, f, cell, roots)
  f.asked.add(cell)
  return undefined
}

/** The late actors of the world `rt` draws follow their cells' records, for the backend's life or till
 *  what this gives is called; `coming` says whether roots of it are still to join the session.
 *  Nothing of a world read whole. */
export function followLateActors(rt: WebgpuPagesRuntime, coming = () => false) {
  const hold = rt.context.worldRoots
  if (!hold?.dag?.headIn) return undefined
  const f: Following = {
    ...{ hold, rootsOf: new Map(), scanned: 0, epoch: -1 },
    ...{ asked: new Set<number>(), joining: new Map(), keeps: new Map() },
    ...{ refused: new Map<number, unknown>(), homeless: new Map<number, GrownPages>() },
    ...{ coming, left: 0 },
  }
  followings.set(rt.run, f)
  // Those whose head is in already: their records came with the roots, or land as the session opens.
  for (const { hlod } of hold.dag.actors)
    if (hlod.late && hold.dag.headIn(hlod.cell)) {
      keepHead(f, hlod.cell)
      f.asked.add(hlod.cell)
    }
  const stop = hold.takeHeads(
    (cell) => arrived(rt, f, cell),
    (cell) => {
      f.refused.delete(cell)
      f.asked.add(cell)
    },
  )
  const end = () => {
    stop?.()
    for (const cell of [...f.keeps.keys()]) dropHead(f, cell)
    if (followings.get(rt.run) === f) followings.delete(rt.run)
  }
  rt.signal.addEventListener('abort', end, { once: true })
  return end
}

/** Between two images: the actors whose head came or went since stand as their cells ask, one that
 *  something still names looked at again at the next. */
export function settleLateActors(rt: WebgpuPagesRuntime) {
  const f = followings.get(rt.run)
  if (!f || !rt.run.gpuSelection) return
  f.readAtOpen ??= f.hold.graph.read
  scan(rt, f)
  settleAsked(rt, f)
  giveBackRanks(rt, f)
  if (!f.unlaid) return
  layLateBlend(rt, f.unlaid)
  f.unlaid = undefined
}

/** The cells asked, each as its holds ask now. */
function settleAsked(rt: WebgpuPagesRuntime, f: Following) {
  const { left } = f
  for (const cell of f.asked) {
    if (settle(rt, f, cell)) f.asked.delete(cell)
    // One actor leaves an image: the next is drawn for the others.
    if (f.left === left) continue
    if (f.asked.size) rt.run.gate.resourcesChanged(CAUSE.worldCover)
    break
  }
}
