/**
 * A SOURCE JOINS THE WEBGPU SESSION IN PLACE: a source the session was not opened with — its rows,
 * its surface — draws a primitive, one the session holds or one it does not. The open's own
 * functions run on its content alone: a primitive the session does not hold joins the manifest and
 * the read queue (`EngineContext.admitPages`); its records are made by the collection that made the
 * others (`createCollector`); the catalogue ranks and lists them (`growCatalogue`) and the pool is
 * laid out for the pages they add (`growWebgpuPagePool`); its surface's textures are taken into the
 * atlas (`appendWebgpuTexture`); its roots wait beside those a growth brings and join the cut with
 * them (`../growth/webgpuGrowth.ts`, `../webgpuGrownCut.ts`), the cut taking them in the room it kept
 * (`appendDagRoots`). A blended or transmissive source brings copies, which join the transparent
 * pass with them (`blend/growth.ts`), the transmissive stages and the distortion's targets
 * made for the first transmissive one. A source the deformation stage moves — a skeleton, morph
 * weights, waves — or one whose vertices are read as floats joins with its records and its float
 * geometries, the stage's code loaded when the session had none (`deformation/growth.ts`). The
 * coplanar layers its pages stack are granted the slots of their own
 * (`frame/prepare/layerGrowth.ts`). Refused, by name, where the catalogue, the pool or the
 * pass cannot hold it (`catalogueRefusal`, `blendRefusal`). The same join takes a source the
 * session draws again, in the class a material moved it to (`joinWebgpuSource`, `classMove.ts`).
 */
import { REQUEST_PRIORITY_MIN } from '../../geometry/dag/request/request.ts'
import type { Texture } from '../../../../sdk-core/src/texture/contract.ts'
import type { ClusterManifest, Primitive } from '../../../../sdk-core/src/contracts/geometry.ts'
import { collectedSink, type Collected } from '../../geometry/selection/collect.ts'
import { pagesBlend } from '../../geometry/selection/collectBlend.ts'
import type { BlendCopy } from '../../geometry/cluster/blendCopyContract.ts'
import type { DrawSource } from '../../geometry/selection/drawSource.ts'
import { sourceSurface, type PageSurface } from '../../geometry/pages/surface.ts'
import { forEachMaterialTexture } from '../../materials/classes/materialTextures.ts'
import { appendWebgpuTexture } from '../../frame/io/appendTexture.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { joinGrownRoots } from '../growth/webgpuGrowth.ts'
import { cutAhead } from '../growth/grownCutStart.ts'
import { shut } from '../growth/growthOf.ts'
import { rootRankOfRow } from '../update.ts'
import type { PlacementRows } from '../rows/rows.ts'
import type { SourceAsked, SourcePages } from '../engineSceneUpdates.ts'
import { primitivePages } from '../../scene/manifestPageIndex.ts'
import { awaitsPageBytes } from '../../geometry/rows/page/pageSlots.ts'
import { objectClassesCompiled } from './classGate.ts'
import { drawnGraphs, graphsArriving } from '../../materials/graph/graphCompiler.ts'
import { wornWhileJoining } from '../../frame/prepare/lateGraphs.ts'
import {
  catalogueRefusal,
  growCatalogue,
  holdCatalogueCover,
  leaveCatalogue,
  loadCatalogueCover,
  unheldCover,
} from '../../frame/prepare/catalogueGrowth.ts'
import { growWebgpuPagePool } from '../../frame/io/memory.ts'
import { fetchHostPages } from '../../frame/io/hostPages.ts'
import { grantDepthLayers } from '../../frame/prepare/layerGrowth.ts'
import { blendRefusal, prepareBlendGrowth } from '../../blend/growth.ts'
import { deformationAhead, prepareDeformationGrowth } from '../../modules/deformation/engine.ts'
import { byRenderOrder, pagedBlendCopiesOf } from '../../frame/prepare/setupCatalogue.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import { SESSION_CLOSED as CLOSED } from '../engineSceneUpdates.ts'
import { askedUnder } from '../../geometry/dag/asking.ts'
import type { PageRec } from '../../geometry/selection/types.ts'
import { sameSelectionUniforms } from '../../gpu/core/selectionCopy.ts'
import { forgetLandingAsk, joiningOf, sourcePrimitive } from './classMoves.ts'
import { joinEnded, letRefusedPagesGo } from './webgpuRelease.ts'

/** `surface`'s textures taken into the atlas: each reads its own cache's chain where it has one
 *  (`appendWebgpuTexture`). */
export async function appendSurfaceTextures(rt: WebgpuPagesRuntime, surface: PageSurface) {
  const textures: [Texture, 'color' | 'data'][] = []
  forEachMaterialTexture(surface, (texture, kind) => void textures.push([texture, kind]))
  for (const [texture, kind] of textures) await appendWebgpuTexture(rt, texture, kind)
}

/** The check after each await of a join: a session closing — its signal aborted — or shut has the
 *  join answer `CLOSED`, the one value a join reports a close by (`refusalOf`), never a throw. */
export const closed = (rt: WebgpuPagesRuntime) => rt.signal.aborted || shut(rt)

/** What a join answers for a source no rows place: its roots are one per row. */
const NO_ROWS = 'a source drawn by no rows'

/** What the join of a class move answers once a later write overtook it, or its source left,
 *  before the catalogue took its pages: nothing of it joined (`classMove.ts`). */
export const LET_GO = 'a later write overtook the class move before it joined'

/** What a class move hands the join of its source's new generation (`classMove.ts`): whether a
 *  later write overtook it — asked after each wait until the catalogue takes its pages —, and what
 *  the join collected, once it did. */
type JoinWatch = {
  overtaken(): boolean
  collected(into: Collected, copies: readonly BlendCopy[]): void
}

/** `refusal`, said of a join whose records the catalogue took (`growCatalogue`): they leave it for
 *  good (`leaveCatalogue`), the census counting out what they wore — counted in, they would hold
 *  their classes for the session's life —, and the pages they brought leave the cover, its list,
 *  the pool and the streamer's catalogue as a released source's do (`letRefusedPagesGo`). */
function leftRefused(rt: WebgpuPagesRuntime, into: Collected, refusal: string) {
  // Read before they name no source.
  const source = into.allPages[0]?.drawSource
  leaveCatalogue(rt, into.allPages)
  letRefusedPagesGo(rt, into.roots, source)
  return refusal
}

/**
 * The end of every join, once nothing refused what `into` collected: the catalogue ranks its pages
 * (`growCatalogue`), the pool is laid out for them, the cover holds what an open's would and loads
 * it, and its roots wait beside those a growth brings, `copies` with them (`joinGrownRoots`), in a
 * cut's room. `undefined` once they wait, else the refusal by name; `LET_GO` where `overtaken`
 * says, while its programs compiled, that a later write overtook it.
 */
export async function joinCatalogued(
  rt: WebgpuPagesRuntime,
  into: Collected,
  copies: readonly BlendCopy[],
  overtaken?: () => boolean,
) {
  // The object enters the scene once the pipelines of its classes are compiled, the image's and the imprints' (`classGate.ts`): none of the tables knows it before.
  // Its programs stay in the modules a rebuild makes meanwhile (`wornWhileJoining`): no await
  // comes between their release and the catalogue taking its records.
  const worn = wornWhileJoining(rt, into.allPages)
  let ended: string | undefined
  try {
    ended = await objectClassesCompiled(rt, into.allPages)
  } finally {
    worn()
  }
  if (closed(rt)) return CLOSED
  // Before the catalogue took its records: nothing of it to let go.
  if (ended) return ended
  // The last wait before the catalogue takes its pages: from here on, it lands.
  if (overtaken?.()) return LET_GO
  const { grown, cover } = growCatalogue(rt, into)
  const refused = () => leftRefused(rt, into, 'the device refused the size of the page pool')
  // A growth that throws took no page either: its records leave as a refused one's do, the join
  // rejecting with its error.
  const housed = await growWebgpuPagePool(rt, grown).catch((error) => {
    refused()
    throw error
  })
  if (!housed) return refused()
  if (closed(rt)) return CLOSED
  // The cover's pages served from memory — a geometry cut at run time — are read from the host
  // first, as the open's cover is (`../../frame/loop/bootstrap.ts`): the pool loads the cover at once,
  // and a page it found without its bytes would be refused for good.
  const unread = () => unheldCover(rt, cover).filter((page) => !rt.services.hasBytes(page))
  const read = await fetchHostPages(rt, unread()).catch(() => undefined)
  if (closed(rt)) return CLOSED
  if (read !== 0 || unread().length)
    return leftRefused(rt, into, 'the host gave no bytes for the pages of its cover')
  holdCatalogueCover(rt, cover)
  // In the pool before its roots join, as a new resource's root pages are uploaded with its add:
  // the image they join draws it.
  await loadCatalogueCover(rt, cover)
  if (closed(rt)) return CLOSED
  appendAll(rt.setup.blendCopies, copies)
  joinGrownRoots(rt, into.roots, copies)
  // A join the cut's room no longer holds waits for the cut made over it, one it holds for the
  // growth of its lists: the image after it its first (`cutAhead`).
  await cutAhead(rt)
  return closed(rt) ? CLOSED : undefined
}

/** The session draws `source` too, from now on; `undefined` once its roots wait to join, else the
 *  refusal by name (a closing session, a device or a catalogue that cannot hold it) — the primitive
 *  it drew leaving the manifest with it, unless another source draws it or joins with it
 *  (`joinEnded`), the one it found held included once the source drawing it left meanwhile, the
 *  pages that source handed the join let go with it: a join asked again brings it anew, where the
 *  manifest kept it, the pages a refusal let go never admitted again and one of the same ranks
 *  refused for good. A join that throws — the collection's 'Missing primitive association', a
 *  device's throw — ends as a refused one, and its promise rejects with that error. */
export async function addWebgpuPlacements(
  rt: WebgpuPagesRuntime,
  source: DrawSource,
  primitive: Primitive,
): Promise<string | undefined> {
  const { gpu, context } = rt
  if (shut(rt) || !gpu.device) return CLOSED
  if (!source.rows) return NO_ROWS
  // The primitive the session holds under the source's ranks is the one the source draws: the
  // manifest's entry shares its pages. One it does not hold joins the manifest.
  const held = sourcePrimitive(rt, source)
  if (held && held.pages !== primitive.pages)
    return 'a primitive of the same ranks drawn from other pages'
  const blend = pagesBlend(primitive, sourceSurface(source)) && blendRefusal(rt)
  if (blend) return blend
  if (!held) {
    // Pushed on the manifest array the collector's finder indexes: found at its next look.
    context.metadata.primitives.push(primitive)
    context.admitPages?.(primitivePages(primitive))
  }
  // A material write met while it joins reaches it as it reaches what the session draws: moved
  // once its roots joined, its records collected maybe before the write (`classMove.ts`).
  const joining = joiningOf(rt).add(source)
  // Landed once it answers no refusal: one that throws ends as a refused one, the error reaching
  // its caller as thrown — where the pages handed to it stayed held and its primitive catalogued.
  let landed = false
  try {
    const refused = await joinWebgpuSource(rt, gpu.device, source)
    landed = !refused
    // Among what the session draws: its materials are in the scene's table from now on.
    if (landed) context.draws.push(source)
    return refused
  } finally {
    if (!landed) forgetLandingAsk(rt, source)
    // Asked as it ends, not of what it found at its start: the source that drew the primitive then
    // may have left while it joined, handing it the pages.
    joinEnded(rt, source, landed)
    // Out of the joining ones in the step it enters what the session draws: no write meets neither.
    joining.delete(source)
  }
}

/**
 * `source`'s records — at its rows, in the surface it wears now — join the session on `device`,
 * whose manifest holds its primitive: its surface's textures into the atlas, its records collected,
 * ranked and laid out, its copies, the programs of its classes and its deformation made before its
 * roots wait to join (`joinCatalogued`). The join of a source that comes (`addWebgpuPlacements`),
 * and of a new generation of one the session draws, in the class a material moved it to
 * (`classMove.ts`), whose `watch` hears what it collected and lets it go, before the catalogue
 * takes it, once a later write overtook it (`LET_GO`).
 */
export async function joinWebgpuSource(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  source: DrawSource,
  watch?: JoinWatch,
) {
  const { setup } = rt
  const ended = () => (closed(rt) ? CLOSED : watch?.overtaken() ? LET_GO : undefined)
  // The material graph's compiler, where its surfaces wear a graph and it is absent, waited for
  // before any of their programs is read — its classes' and the blend programs' its blended copies
  // are drawn by (`prepareBlendGrowth`) —: the frames draw on meanwhile, the object not in them yet
  // (`graphsArriving`). A close, or a later write overtaking it, during the round ends it there:
  // nothing of its surface is taken.
  const arriving = graphsArriving(drawnGraphs([source]), rt)
  if (arriving) {
    await arriving
    const gone = ended()
    if (gone) return gone
  }
  await appendSurfaceTextures(rt, sourceSurface(source))
  let end = ended()
  if (end) return end
  const into = collectedSink()
  setup.collector.add(source, into)
  const full = catalogueRefusal(rt, into.allPages)
  if (full) return full
  // The coplanar layers its pages stack, which the session draws in sets of slots of their own.
  if (!(await grantDepthLayers(rt, device, into.allPages)))
    return 'the device refused the slots of its coplanar layers'
  if ((end = ended())) return end
  return joinCopied(rt, into.roots, async (copies) => {
    watch?.collected(into, copies)
    if (!(await prepareBlendGrowth(rt, device, copies, into.allPages)))
      return 'the device refused the transparent pass'
    if ((end = ended())) return end
    // The deformation stage, and the float geometries its pages read, for what moves or is rewritten.
    if (!(await prepareDeformationGrowth(rt, device, into.roots, into.allPages)))
      return 'the deformation stage or the float pool was refused'
    if ((end = ended())) return end
    return joinCatalogued(rt, into, copies, watch && (() => watch.overtaken()))
  })
}

/** Whether `roots`, of one join, wait for the cut that takes them (`joinGrownRoots`). */
export const rootsWait = (rt: WebgpuPagesRuntime, roots: Collected['roots']) =>
  !!roots.length && !!rt.growth?.roots.includes(roots[0])

/**
 * `join` of `roots`, told the copies they draw blended or transmissive, ordered as an open orders
 * them and held by the session beside its own (`pagedBlendCopies`). Refused or thrown, it leaves
 * none there, unless its roots wait already: each join places its roots in worlds of its own
 * (`placementsOf`), so no other draws by them.
 */
export async function joinCopied(
  rt: WebgpuPagesRuntime,
  roots: Collected['roots'],
  join: (copies: BlendCopy[]) => Promise<string | undefined>,
) {
  const { pagedBlendCopies } = rt.setup
  let landed = false
  try {
    const refused = await join(pagedBlendCopiesOf(roots, pagedBlendCopies).sort(byRenderOrder))
    landed = !refused
    return refused
  } finally {
    if (!landed && !rootsWait(rt, roots))
      for (const { world } of roots) pagedBlendCopies.delete(world)
  }
}

/** A model's manifest was read for a world whose session runs: what its content will need is asked
 *  of the device now, beside the reads of its scene and before any of its sources joins
 *  (`addWebgpuPlacements`) — the deformation stage's pipelines, for a primitive that deforms and a
 *  session that made none yet (`deformationAhead`). Nothing awaits them: the join finds them built
 *  or building on the device. */
export function foreseeWebgpuManifest(
  rt: WebgpuPagesRuntime,
  metadata: Pick<ClusterManifest, 'primitives'>,
) {
  const { gpu, vis } = rt
  if (shut(rt) || !gpu.device || vis.deformationCompute) return
  deformationAhead(
    rt,
    gpu.device,
    metadata.primitives.some((primitive) => !!primitive.deformation),
  )
}

/** Each root's last ask for its missing pages: one at a time, whatever the frames between two
 *  residency updates. */
const asked = new WeakMap<object, { readonly left: number }>()

/** Whether row `row` of `rows` draws with all its pages in the image that follows
 *  (`PlacementGrowth.sourceResident`, `webgpuSourcePages`). */
export const webgpuSourceResident = (rt: WebgpuPagesRuntime, rows: PlacementRows, row: number) =>
  pagesOf(rt, rows, row, false) === 'resident'

/** How row `row` of `rows` draws in the image that follows (`EngineSceneUpdates.sourcePages`), in
 *  one walk of its pages: resident, every page given up for good, or missing (`pagesOf`). */
export const webgpuSourcePages = (rt: WebgpuPagesRuntime, rows: PlacementRows, row: number) =>
  pagesOf(rt, rows, row, true)

/** How row `row` of `rows` draws in the image that follows: `'resident'` — the root that reads it in
 *  the cut (`rootRankOfRow`, the rows' index the follow keeps), and every page of its primitive in
 *  its pool slot with its bytes: what that image's residency pass flags resident, its record written
 *  in the same pass (`../../geometry/cluster/clusterResidency.ts`): a root that joined the cut with
 *  its cover loaded draws whole in the image of its join —; where `given` asks, `'given-up'` — every
 *  page it misses given up for good, its bytes failed or the opening could not read it (`refused`):
 *  no wait for it ever ends with it whole —; else `'missing'`. The pages missing are asked for
 *  (`prefetch`), seen or not: the finest levels of a cell's merged mesh lie inside the placements it
 *  merges, whose depth hides them from the cut's requests (`../../geometry/dag/request/request.ts`),
 *  and the coarser ones would stand in for them beside those placements for good. */
function pagesOf(
  rt: WebgpuPagesRuntime,
  rows: PlacementRows,
  row: number,
  given: boolean,
): SourcePages {
  const { selectionRoots, clusters } = rt.layout
  const root = selectionRoots[rootRankOfRow(selectionRoots, rows, row)]
  const base = root?.packedBase
  if (!root || base === undefined || shut(rt)) return 'missing'
  // While its last ask is still to be read, a page missing that may land answers.
  const waiting = (asked.get(root)?.left ?? 0) > 0
  const { residency } = rt.services
  const missing: number[] = []
  let awaited = false
  for (let page = 0; page < root.pages.length; page++)
    if (clusters.offsetOf(base + page) < 0 || awaitsPageBytes(root.pages[page])) {
      awaited ||= !given || !residency.refused(root.pages[page])
      if (waiting && awaited) return 'missing'
      missing.push(base + page)
    }
  if (!missing.length) return 'resident'
  // Below every view's requests: its placements draw meanwhile.
  if (!waiting) asked.set(root, residency.prefetch(missing, 1, REQUEST_PRIORITY_MIN))
  return awaited ? 'missing' : 'given-up'
}

/**
 * How row `row` of `rows`, hidden while a mesh waits on its hand-over to it, draws under the camera's
 * last readback (`EngineSceneUpdates.sourceAsked`): `'asked'` at once with every page resident, as
 * it always drew; else listed for the camera's cut to walk (`GpuSelection.askWorld`), then `'asked'`
 * once a readback cut after it entered, and after its pages last landed, asks no page of it still to
 * land — its view's pages, not every page of its primitive: nothing is prefetched —, or once the
 * pool's budget holds the cut coarser than it asks (`coverageBudgetLimited`), the image a budget
 * allows any mesh; `'moved'` when that readback's view is one the camera has left since, its asks
 * maybe not the view's; `'waiting'` before, while the list is full, or while an asked page is still
 * to land. A readback cut before its pages landed asks nothing past them: the descent reaches one
 * level past the pages resident (`../../geometry/dag/encode.ts`, `levelsDispatched`), so the level
 * finer than those it asked is asked only by a readback cut on them (`askRow`, `held`).
 */
export function webgpuSourceAsked(
  rt: WebgpuPagesRuntime,
  rows: PlacementRows,
  row: number,
): SourceAsked {
  const { selectionRoots } = rt.layout
  const rank = rootRankOfRow(selectionRoots, rows, row)
  const root = selectionRoots[rank]
  const base = root?.packedBase
  if (!root || base === undefined || shut(rt)) return 'waiting'
  const { left, resident } = stillToLand(rt, root.pages, base)
  if (left === 'none') return 'asked'
  const since = rt.run.gpuSelection?.askWorld(rank, true, resident)
  const adopted = rt.views.main.cut?.adopted
  if (since === undefined || !adopted || askedUnder(adopted) < since) return 'waiting'
  if (left === 'asked' && !rt.run.coverageBudgetLimited) return 'waiting'
  return sameSelectionUniforms(adopted.uniforms, rt.run.selectionUniforms) ? 'asked' : 'moved'
}

/** Row `row` of `rows`, which a mesh waited on its hand-over to, let go before it
 *  (`EngineSceneUpdates.sourceLetGo`): it leaves the camera's list at once (`GpuSelection.askWorld`),
 *  the cut walking it for no page any more, and a mesh that takes it again is listed anew, at a new
 *  revision of the list — never handed over on a readback cut for the one that let it go. */
export function webgpuSourceLetGo(rt: WebgpuPagesRuntime, rows: PlacementRows, row: number) {
  const rank = rootRankOfRow(rt.layout.selectionRoots, rows, row)
  if (rank >= 0 && !shut(rt)) rt.run.gpuSelection?.askWorld(rank, false)
}

/** The packed pages row `row` of `rows` draws from — its root's first (`packedBase`) and how many
 *  —, none for a row no root reads (`EngineSceneUpdates.sourceSpan`): where a proof finds a mesh
 *  among the pages an image drew from, read apart from any rule of its hand-over. */
export function webgpuSourceSpan(rt: WebgpuPagesRuntime, rows: PlacementRows, row: number) {
  const { selectionRoots } = rt.layout
  const root = selectionRoots[rootRankOfRow(selectionRoots, rows, row)]
  const base = root?.packedBase
  return root && base !== undefined && !shut(rt) ? { base, count: root.pages.length } : undefined
}

/** What `stillToLand` found, written at each call: a record of the module's, read at once. */
const landing = { left: 'none' as 'none' | 'unasked' | 'asked', resident: 0 }

/** Which of `pages`, packed from `base`, are still to land — none, only pages the image does not
 *  ask for, or one it asks for (`WebgpuResidencySets.asks`) —, and how many are resident. A page
 *  given up for good has landed: no wait ends with it. */
function stillToLand(rt: WebgpuPagesRuntime, pages: readonly PageRec[], base: number) {
  const { clusters } = rt.layout,
    { residency, residencySets } = rt.services
  landing.left = 'none'
  landing.resident = 0
  for (let page = 0; page < pages.length; page++) {
    const rec = pages[page]
    if (clusters.offsetOf(base + page) >= 0 && !awaitsPageBytes(rec)) landing.resident++
    else if (!residency.refused(rec)) {
      if (residencySets.asks(rec)) landing.left = 'asked'
      else if (landing.left === 'none') landing.left = 'unasked'
    }
  }
  return landing
}
