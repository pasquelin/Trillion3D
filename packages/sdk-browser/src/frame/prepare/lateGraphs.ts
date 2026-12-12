import { nothing } from '../../../../sdk-core/src/runtime/nothing.ts'
import { trackWhileLoading } from '../../lighting/deferred/compileLedger.ts'
import { compilesOf, refusedFinal, RetryRow } from '../../lighting/deferred/fullscreen.ts'
import { deviceLost, lostSignal } from '../../gpu/core/deviceOwners.ts'
import { limitOf } from '../../materials/closures/closureLimit.ts'
import {
  forgetTogether,
  graphRastersOf,
  holdsPrograms,
  joinedRasters,
  liveGraphRasters,
  rastersAdded,
  refuseVerdict,
  wearsRefused,
  withoutRefused,
  type GraphRasters,
} from '../../materials/graph/graphRasters.ts'
import type { GraphSurface } from '../../materials/graph/surfaceProgram.ts'
import type { PageRec } from '../../geometry/selection/types.ts'
import { temporalAside } from '../../post/taa/prepare.ts'
import { createVisModule } from '../../visibility/passes/shaders.ts'
import { cameraMasks } from '../../visibility/shader/maskSets.ts'
import { maskMovesDepth } from '../../materials/graph/maskProgram.ts'
import { visibilityWpo } from '../../visibility/shader/wpoSets.ts'
import { rasterStagesOf } from '../../visibility/raster/raster.ts'
import { tessellationDrawable } from '../../visibility/tessellation/wanted.ts'
import { tessellationPrograms } from '../../modules/displacement/engine.ts'
import { shadowsCode } from '../../modules/shadows/engine.ts'
import { hairWanted } from '../../modules/hair/engine.ts'
import { releasePipelines } from '../../gpu/core/pipelineCache.ts'
import type { Clipping } from '../../gpu/core/clipDistances.ts'
import type { ClippedRaster } from '../backend/state/vis.ts'
import { releaseClipped } from '../render/clippedRelease.ts'
import { isCancelled } from '../../session/engine/common.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { rasterPipelinesOver, takeRasterPipelines } from './visibilitySteps.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { SESSION_CLOSED } from '../../placement/engineSceneUpdates.ts'
import { entryOf } from '../../../../math/src/sequence/counts.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'

/** The name each stretch of the rebuild's rounds is tracked under (`heldCompiles`). */
const REBUILD = 'material graph rebuild'

/** What a join answers whose graphs wear a program the device refused to make the rasters' modules
 *  of (`graphsRefused`): it stays outside the scene, said by that name — it would be drawn without
 *  its cutout or its offset. */
export const GRAPHS_REFUSED = 'the device refused the cutout or offset of one of its graphs'

/**
 * THE GRAPH OUTPUTS OF A SESSION THAT GREW. The cutouts and offsets the rasters evaluate are those of
 * the programs the session's surfaces wear (`WebgpuVisState.rasters`), held at its open; a surface
 * whose graph joined since — a material assigned, a graph edited — brings a program no module holds.
 * A source about to join brings its own before it enters (`../../placement/append/classGate.ts`), a
 * graph written in place before its record carries it (`graphRastersHeld`); at the frame's entry that
 * retakes the census, the programs it counts that the set lacks join it. The set that holds them is
 * made aside (`WebgpuVisState.rastersAside`), and every reader's programs over it compiled off the
 * frame while the set in place draws — the session not opened again:
 * - the visibility raster's module and its pipelines, the voxel slots' with them;
 * - the software raster's pipelines (`rasterStagesOf`), and its tessellation's where the image may
 *   tessellate;
 * - the shadow maps' rasters, software and classic, and every pipeline their frame waits for
 *   (`rastersCompiles`);
 * - where an offset joined: the velocity stage and the temporal pass of every view that holds them,
 *   and the stage's programs, whose vertices are placed by the offsets (`temporalAside`; the pass's
 *   history starts again).
 * The set is then swapped in, in one step between two images: the visibility raster's pipelines
 * taken, the set put in place, the stages and passes made aside put in theirs; the software raster
 * is made again over it by the next frame's entry (`ensureGpuRaster`), whose asks find every program
 * made. Before the session's first image the frames wait for the rebuild; after it none does — a
 * page's read waits for it (`swapsSettled`) and its landing draws a view at rest again
 * (`materialGraphs`). Meanwhile no surface wears a program the set in place lacks: an object waits
 * outside the scene for the swap (`classGate`), and a record written in place keeps the values it
 * held, its surface drawn with its last graph (`graphRastersHeld`). What the set in place held goes
 * with it: its pipelines let go, the raster, the stages and the passes it replaced retired with the
 * image that may still bind them, the modules made of it going with the set (`rastersOwner`). The
 * classes of the resolve are asked after, over the set (`framePipelines.ts`); the transparent pass
 * takes the set when it builds its programs for the copies a session gains (`growth.ts`).
 * The set made holds the programs the session's surfaces wear alone (`liveSurfaces`): one no surface
 * wears any more — a graph edited away, a source let go — is left out, the modules made of the set
 * that held it going with that set; but while a record written in place is held, whose rows carry a
 * program the set in place holds, none is left out (`keep`). A program that leaves alone makes no
 * module again, and holds no frame.
 *
 * A program the device refuses (`WebgpuVisState.rastersRefused`, `rebuildRasters`) is left out of
 * the sets made after, the others made: for good where it was refused alone, in a set of its own;
 * where it passed so but was refused joined to the set in place, until a set swapped in brings a
 * program the rest swapped in then lacked — another graph joined —, one that only reshuffles those
 * it held lifting nothing (`forgetTogether`).
 * A record held for it ends its hold on the values it wore, its surface drawn whole with its last
 * graph (`TableClasses.refused`), and an object wearing it is refused its entry (`GRAPHS_REFUSED`):
 * neither is drawn without its cutout or offset.
 * A refusal that may pass marks nothing: the set is made again after the engine's backoff.
 */
export function followGraphRasters(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  worn: Worn,
  keep = false,
) {
  const { vis } = rt,
    base = vis.rastersAside ?? vis.rasters,
    closures = limitOf(vis),
    refused = vis.rastersRefused
  // A closed session, or one whose device was lost, makes nothing again.
  if (ended(rt, device)) return
  if (!holdsPrograms(base, worn.surfaces, closures, refused)) {
    const live = liveSurfaces(rt, worn.surfaces)
    const next = withoutRefused(
      keep || vis.materialTable.holding
        ? graphRastersOf(live, base, closures)
        : liveGraphRasters(live, base, closures, vis.materialTable.keptPrograms),
      refused,
    )
    vis.rastersAside = next
    rt.diag.engineDiagnostic(
      'material-graph-rasters-late',
      'A graph joined the session: the modules that hold its masks and offsets are made aside, then swapped in',
      { pixelPrograms: next.pixelPrograms.length, offsets: next.offsets.length },
    )
  }
  // One rebuild at a time, the waits of its refusals that may pass among it: it takes the set aside
  // as it stands at each round, and rounds again while it moved. A set aside never lacks one.
  if (vis.rastersAside && !vis.rasterRebuild) vis.rasterRebuild = rebuildRasters(rt, device)
}

/** Whether `rt`'s session closed, or `device` was lost: nothing is made again. */
const ended = (rt: WebgpuPagesRuntime, device: GPUDevice) =>
  isCancelled(rt.signal) || deviceLost(device)

/**
 * Whether the rasters in place hold the programs `surfaces` wear — those a value written in place
 * moves a surface onto, whose record is held until then (`../../materials/table/materialHold.ts`):
 * a row that carried a program the modules in place lack would be drawn without its cutout or its
 * offset, as each module chooses the program by its id, and a class of it made over them would lack
 * its offset (`shadeWpo`). Where they do not, the set holding them is made aside, the programs of the
 * set in place kept (`followGraphRasters`), no frame held: false until it is swapped in. Where the
 * device refused one of them it stays false, no rebuild started for it: the hold asks
 * `graphsRefused` and ends on the values it wore.
 */
export function graphRastersHeld(rt: WebgpuPagesRuntime, surfaces: readonly GraphSurface[]) {
  const { vis } = rt,
    device = rt.gpu.device
  if (holdsPrograms(vis.rasters, surfaces, limitOf(vis))) return true
  if (device) followGraphRasters(rt, device, { surfaces }, true)
  return false
}

/** Whether a program `surfaces` wear is one the device refused to make modules of
 *  (`WebgpuVisState.rastersRefused`), which no set holds: an object wearing it is refused its entry
 *  (`GRAPHS_REFUSED`), and a record held for it ends its hold on the values it wore. */
export const graphsRefused = ({ vis }: WebgpuPagesRuntime, surfaces: Iterable<GraphSurface>) =>
  wearsRefused(vis.rastersRefused, surfaces, limitOf(vis), vis.rasters.textures)

/** What a graph rebuild reads the surfaces of (`followGraphRasters`): a census, read anew at each
 *  read — its surfaces are walked once a read. */
type Worn = { readonly surfaces: Iterable<GraphSurface> }

/** A join on its way and the records it brings: one for each call, whatever its list — two joins
 *  of one list each hold it until their own end. */
type Join = { readonly pages: readonly PageRec[] }

/** Each session's joins on their way (`wornWhileJoining`): the programs their records wear stay in
 *  the set a rebuild makes before the catalogue holds them. */
const joining = new WeakMap<WebgpuPagesRuntime, Set<Join>>()
const noJoins = () => new Set<Join>()

/** `pages`, a join on its way into `rt` (`../../placement/append/webgpuAppend.ts`), wear their
 *  surfaces from now on (`liveSurfaces`), until the function returned is called: that join's end
 *  alone, another join of the same list holding them still. */
export function wornWhileJoining(rt: WebgpuPagesRuntime, pages: readonly PageRec[]) {
  const held = entryOf(joining, rt, noJoins),
    join: Join = { pages }
  held.add(join)
  return () => void held.delete(join)
}

/** `surfaces`, and those the session's records wear — every one not let go for good
 *  (`PageRec.left`), opaque or blended, as at the open (`holdGraphRasters`) — and the records of its
 *  joins on their way (`wornWhileJoining`) wear, each once. */
function liveSurfaces(rt: WebgpuPagesRuntime, surfaces: Iterable<GraphSurface>) {
  const live = new Set<GraphSurface>(surfaces)
  for (const rec of rt.setup.allPages) if (!rec.left) live.add(rec.material)
  for (const { pages } of joining.get(rt) ?? []) for (const rec of pages) live.add(rec.material)
  return live
}

/**
 * Once the rasters in place hold the programs `worn`'s surfaces wear: what an object joining waits
 * for before its classes are made over them (`../../placement/append/classGate.ts`), `undefined`
 * answered. Each rebuild it waits for is followed again where it ended without them — its set
 * dropped for one that left them out —. A program they wear that the device refused
 * (`graphsRefused`) ends the wait, `GRAPHS_REFUSED` answered: the object stays outside the scene,
 * never entering without the cutout or offset the set in place lacks. A session closed meanwhile,
 * or its device lost, ends the rebuild and the wait with it, `SESSION_CLOSED` answered.
 */
export async function graphRastersJoined(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  worn: Worn,
): Promise<string | undefined> {
  const { vis } = rt
  for (;;) {
    if (holdsPrograms(vis.rasters, worn.surfaces, limitOf(vis))) return undefined
    if (ended(rt, device)) return SESSION_CLOSED
    if (graphsRefused(rt, worn.surfaces)) return GRAPHS_REFUSED
    // Its programs neither held nor refused: the set aside holds them, and a rebuild makes it.
    followGraphRasters(rt, device, worn)
    await vis.rasterRebuild
  }
}

/**
 * The set aside made and swapped in, round after round while it moved, until none is aside
 * (`roundOver`). Each stretch of rounds is tracked as one compile while the session loads
 * (`roundsOver`), from its first round to its end or to the refusal that may pass it ends on, the
 * refusals for good handled and their rest swapped in among it: the first image waits for it, a
 * page's read after it (`swapsSettled`) — never for the wait of a refusal that may pass. A round
 * the device refused:
 * - for good (`refusedFinal`): the programs the set in place lacks tried alone, then those that
 *   passed joined to the set in place, halved where it fails (`blamed`). One that fails is marked —
 *   for good where it failed alone, else together, until a set swapped in brings a program the rest
 *   swapped in lacked (`forgetTogether`). Said once by kind, and left out
 *   of the set aside, which goes on without them (`refusedFor`). Where the set brought no program the
 *   set in place lacks, none is blamed: the set dropped, said by its own name (`dropped`);
 * - for a cause that may pass, or one for good that no addition met again: nothing marked, the set
 *   aside made again once the engine's one retry waited it out (`retried`), off the frame, no image
 *   waiting for it.
 * A close or a lost device ends it at once, no set kept aside. The rebuild leaves `rasterRebuild`
 * in the step that finds none aside: a set put aside after starts its own.
 */
async function rebuildRasters(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const { vis } = rt,
    row = new RetryRow()
  try {
    for (;;) {
      const stretch = roundsOver(rt, device, row)
      trackWhileLoading(device, landing(stretch), REBUILD)
      const { retry, error } = await stretch
      if (!retry) return
      await retried(rt, device, row, error)
    }
  } finally {
    vis.rasterRebuild = undefined
    if (ended(rt, device)) vis.rastersAside = undefined
  }
}

/** What a stretch of rounds ended on (`roundsOver`): whether it swapped a set in, and whether on a
 *  refusal that may pass (`retry`, its `error`), waited out before the next stretch. */
type Stretch = { readonly swapped: boolean; readonly retry: boolean; readonly error?: unknown }

/** What the compile ledger follows of a stretch (`trackWhileLoading`): landed where it swapped a set
 *  in — a page's read that waited for it is owed an image (`swapsLanded`) —, refused where it
 *  swapped none, which changes nothing an image shows. */
const landing = (stretch: Promise<Stretch>) =>
  stretch.then(({ swapped }) => {
    if (!swapped) throw new Error('no set of graph outputs swapped in')
  })

/**
 * The rounds of a rebuild (`rebuildRasters`) from now until none is aside, the session ended, or a
 * round is refused for a cause that may pass — or for good with nothing proven (`blamed`) —, which
 * the stretch ends on (`Stretch.retry`). A round refused for good is handled in it: the set it
 * brought dropped (`dropped`), or the programs to blame marked (`refusedFor`) and the rest made in
 * the next round of the stretch.
 */
async function roundsOver(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  row: RetryRow,
): Promise<Stretch> {
  const { vis } = rt
  let swapped = false
  for (let next = vis.rastersAside; next && !ended(rt, device); next = vis.rastersAside) {
    try {
      if (await roundOver(rt, device, next)) swapped = true
      row.landed()
    } catch (error) {
      if (ended(rt, device)) break
      const added = rastersAdded(next, vis.rasters),
        final = refusedFinal(error, device)
      if (final && !added.length) {
        dropped(rt, error)
        continue
      }
      const verdict = final ? await blamed(rt, device, added) : undefined
      if (ended(rt, device)) break
      if (!verdict) return { swapped, retry: true, error }
      refusedFor(rt, verdict, error)
    }
  }
  return { swapped, retry: false }
}

/** One round over `next` (`rebuildRasters`): every reader's programs made aside (`rastersOver`),
 *  swapped in where `next` is still the set aside — true then —, let go where it moved. Rejects
 *  with the making's refusal alone: what the swap, its telling or the letting go throws is no
 *  refusal (`contained`). */
async function roundOver(rt: WebgpuPagesRuntime, device: GPUDevice, next: GraphRasters) {
  const { vis } = rt
  const made = await rastersOver(rt, device, next)
  const swaps = vis.rastersAside === next
  contained(rt, () => {
    if (!swaps) return made.drop()
    vis.rastersAside = undefined
    if (forgetTogether(vis.rastersRefused, next)) vis.materialTable.rereadAccepted()
    made.swap()
    rt.run.gate.resourcesChanged(CAUSE.materialGraphs)
  })
  return swaps
}

/** `act` run, what it throws said under its own name and contained: a swap, its telling or a
 *  letting go that throws refuses no program, and the rebuild goes on. */
function contained(rt: WebgpuPagesRuntime, act: () => void) {
  try {
    act()
  } catch (error) {
    rt.diag.diagnosticFailure('material-graph-rasters-swap-failed', error)
  }
}

/** What a round refused for good proves of the programs it added (`blamed`): those refused alone,
 *  in a set of their own (`forGood`), and those that passed so but were refused joined to the set in
 *  place and to the programs that passed before them (`together`). */
type Verdict = { readonly forGood: GraphRasters[]; readonly together: GraphRasters[] }

/**
 * Those of `added`, each a program alone (`rastersAdded`), that make a set the device refuses for
 * good, tried as a round would make them (`trial`). First each alone, in a set of its own: one
 * refused so is refused for good, as no set will ever hold it. Then those that passed, joined to the
 * set in place all at once (`joinable`): where that set passes, none of them is to blame; where it
 * fails, it is halved, each half joined to the set in place and to what passed before it, down to
 * the programs that make it fail, refused together — the set in place beside them may be what the
 * device cannot hold, a module grown past its limits —, until a set swapped in brings a program the
 * rest swapped in then lacked (`forgetTogether`). A small trial for each program added, then one of
 * the whole set where it passes, a few more for each one to blame: never a module of the set in
 * place made again for each program. `undefined` where one is refused for a cause that may pass,
 * none is refused — the round's refusal not met again —, or the session ended: nothing is proven
 * then.
 */
async function blamed(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  added: readonly GraphRasters[],
): Promise<Verdict | undefined> {
  const verdict: Verdict = { forGood: [], together: [] },
    alone: GraphRasters[] = []
  for (const one of added) {
    if (ended(rt, device)) return undefined
    const made = await trial(rt, device, one, one.offsets.length > 0)
    if (made === undefined) return undefined
    ;(made ? alone : verdict.forGood).push(one)
  }
  if (alone.length && !(await joinable(rt, device, rt.vis.rasters, alone, verdict.together)))
    return undefined
  return verdict.forGood.length || verdict.together.length ? verdict : undefined
}

/** Whether the device makes what a round refuses made over `set`, `offset` where the programs tried
 *  hold an offset (`trialOver`): `undefined` where it refused it for a cause that may pass. */
async function trial(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  set: GraphRasters,
  offset: boolean,
) {
  try {
    await trialOver(rt, device, set, offset)
    return true
  } catch (error) {
    return refusedFinal(error, device) ? false : undefined
  }
}

/**
 * `group`, programs that each passed alone (`blamed`), joined to `passed` — the set in place and the
 * programs that passed before them — at once and tried (`trial`); where the device refuses that set
 * for good, halved, the first half joined, then the second onto what passed of it, down to the
 * programs it refuses joined, added to `together`. The set that passed; `undefined` where a trial
 * was refused for a cause that may pass, or the session ended.
 */
async function joinable(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  passed: GraphRasters,
  group: readonly GraphRasters[],
  together: GraphRasters[],
): Promise<GraphRasters | undefined> {
  if (ended(rt, device)) return undefined
  let tried = passed,
    offset = false
  for (const one of group) {
    tried = joinedRasters(tried, one)
    offset ||= one.offsets.length > 0
  }
  const made = await trial(rt, device, tried, offset)
  if (made === undefined) return undefined
  if (made) return tried
  if (group.length === 1) {
    together.push(group[0])
    return passed
  }
  const half = group.length >> 1
  const first = await joinable(rt, device, passed, group.slice(0, half), together)
  return first && joinable(rt, device, first, group.slice(half), together)
}

/** What a round refuses made over `set`, then let go (`blamed`): the visibility raster, and where
 *  `offset` — the program tried is an offset — the temporal stage and pass over its offsets. */
async function trialOver(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  set: GraphRasters,
  offset: boolean,
) {
  releasePipelines((await visRasterOver(rt, device, set)).raster)
  if (offset) (await temporalAside(rt, device, set.offsets, stageReach(rt))).drop()
}

/** What the velocity stage's programs are compiled for over a set made aside (`temporalAside`): the
 *  displaced images where the image may tessellate, the strands' where it may draw strands. */
const stageReach = (rt: WebgpuPagesRuntime) => ({
  displaced: tessellationDrawable(rt),
  strands: hairWanted(rt),
})

/** The set aside the next round makes: the one put aside now, where it brings a program the set in
 *  place lacks (`rastersAdded`) — one that only leaves out programs no surface wears makes no
 *  module again, and swaps nothing in. */
function asideLeft(vis: WebgpuPagesRuntime['vis'], aside = vis.rastersAside) {
  vis.rastersAside = aside && rastersAdded(aside, vis.rasters).length ? aside : undefined
}

/** A round refused for good that brought no program the set in place lacks — it only left out
 *  programs no surface wears —: no program to blame, nothing marked; its set dropped, said by its
 *  own name, the set in place drawing on (`asideLeft`). */
function dropped(rt: WebgpuPagesRuntime, error: unknown) {
  asideLeft(rt.vis)
  rt.diag.diagnosticFailure('material-graph-rebuild-dropped', error)
}

/** A round refused for good, said once by kind: the programs `verdict` blames named refused, for
 *  good or together over the rest swapped in next (`refuseVerdict`), and left out of the set aside,
 *  made in the next round unless nothing of it is left that the set in place lacks (`asideLeft`). */
function refusedFor(rt: WebgpuPagesRuntime, { forGood, together }: Verdict, error: unknown) {
  const { vis } = rt
  const { rest, lifted } = refuseVerdict(
    vis.rastersRefused,
    forGood,
    together,
    vis.rastersAside ?? vis.rasters,
  )
  asideLeft(vis, rest)
  if (lifted) vis.materialTable.rereadAccepted()
  if (forGood.length) rt.diag.diagnosticFailure('material-graph-rebuild-refused', error)
  if (together.length) rt.diag.diagnosticFailure('material-graph-rebuild-refused-together', error)
}

/** A round refused for a cause that may pass — a pipeline the device failed to make, memory short
 *  —, nothing marked: said at the first refusal of a row, then waited out by the engine's one retry
 *  (`RetryRow`), longer at each refusal in a row. A close or a lost device ends the wait at once.
 *  The wait's end is held by its listeners alone, the timer's weakly: once a close ended it, the
 *  timer keeps nothing of the session: where the wait's end was collected, it calls `nothing`. */
function retried(rt: WebgpuPagesRuntime, device: GPUDevice, row: RetryRow, error: unknown) {
  const lost = lostSignal(device)
  return new Promise<void>((resolve) => {
    const over = () => {
      rt.signal.removeEventListener('abort', over)
      lost.removeEventListener('abort', over)
      resolve()
    }
    rt.signal.addEventListener('abort', over)
    lost.addEventListener('abort', over)
    if (row.refused(over, nothing))
      rt.diag.diagnosticFailure('material-graph-rebuild-retried', error)
  })
}

/** The visibility raster over `set`: its module and its pipelines made aside
 *  (`rasterPipelinesOver`) — what holds the set's cutouts and offsets first —, cutting at a view's
 *  plane as `clipping` says, the session's way by default (a mirror's own: `../render/clippedRaster.ts`). */
export async function visRasterOver(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  set: GraphRasters,
  clipping = rt.setup.clipping,
) {
  const variant = rt.context?.diagnosticGpuVariant,
    masks = cameraMasks(set)
  const visModule = await createVisModule(device, variant, clipping, masks, visibilityWpo(set))
  return rasterPipelinesOver(
    rt,
    device,
    { visModule, visBindGroupLayout: rt.vis.visBindGroupLayout! },
    variant,
    maskMovesDepth(masks),
    set,
    clipping,
  )
}

/** Every reader's programs over `next`, made aside (`followGraphRasters`): `swap` puts the set in
 *  place with them, `drop` lets them go — the temporal passes made aside swapped in or let go
 *  whatever the raster's pipelines throw. A session closed meanwhile keeps none. */
async function rastersOver(rt: WebgpuPagesRuntime, device: GPUDevice, next: GraphRasters) {
  const { vis } = rt
  const raster = await visRasterOver(rt, device, next)
  // A mirror's set cut at its plane is made over `next` beside the session's: swapped in together, the mirror never
  // draws with outputs its set was not made over (`../render/clippedRaster.ts`), uncut while one compiles. Its refusal
  // refuses no graph: the mirror asks its own again, as before.
  const clipping = vis.clipped?.clipping
  const clipped = clipping
    ? await visRasterOver(rt, device, next, clipping).catch(() => undefined)
    : undefined
  let temporal: Awaited<ReturnType<typeof temporalAside>> | undefined
  const drop = () => {
    try {
      releasePipelines(raster.raster)
      if (clipped) releasePipelines(clipped.raster)
    } finally {
      temporal?.drop()
    }
  }
  try {
    ;[temporal] = await Promise.all([
      temporalAside(rt, device, next.offsets, stageReach(rt)),
      Promise.allSettled(readerCompiles(rt, device, next)),
    ])
    rt.signal.throwIfAborted()
  } catch (error) {
    contained(rt, drop)
    throw error
  }
  return {
    drop,
    swap() {
      try {
        takeRasterPipelines(vis, raster)
      } finally {
        vis.rasters = next
        swapClipped(vis, clipping, clipped && { clipping: clipping!, rasters: next, made: clipped })
        temporal?.swap()
      }
    },
  }
}

/** The mirror's set made over the new outputs (`made`) put in the place of the one cut `clipping` it was made beside,
 *  that one let go; where the mirror came to cut another way meanwhile, or let its set go, `made` is let go instead. */
function swapClipped(
  vis: WebgpuPagesRuntime['vis'],
  clipping: Clipping | undefined,
  made: ClippedRaster | undefined,
) {
  if (!made) return
  if (vis.clipped?.clipping !== clipping) return releasePipelines(made.made!.raster!)
  releaseClipped(vis)
  vis.clipped = made
}

/** The compiles of the programs the readers of the set ask over `next` beside the visibility
 *  raster's and the temporal pass's (`rastersOver`), each not compiled yet started off the frame,
 *  none asked (`compilesOf`): the software raster's, its tessellation's where the image may
 *  tessellate, the shadow maps'. A refused one is waited for as one landed: what binds it draws
 *  without it, as it would have. */
function readerCompiles(rt: WebgpuPagesRuntime, device: GPUDevice, next: GraphRasters) {
  const compiles: Promise<unknown>[] = compilesOf(rasterStagesOf(device, next)) ?? []
  const kernels = tessellationDrawable(rt)
    ? tessellationPrograms(device, !!rt.setup.clipping, next)
    : undefined
  if (kernels) appendAll(compiles, compilesOf(kernels) ?? [])
  appendAll(compiles, shadowsCode()?.rastersCompiles(rt, device, next) ?? [])
  return compiles
}
