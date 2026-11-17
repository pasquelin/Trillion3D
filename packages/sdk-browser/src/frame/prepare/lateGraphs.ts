import { trackWhileLoading } from '../../lighting/deferred/compileLedger.ts'
import { limitOf } from '../../materials/closures/closureLimit.ts'
import {
  graphRastersOf,
  holdsPrograms,
  liveGraphRasters,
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
import { hairWanted } from '../../modules/hair/wanted.ts'
import { releasePipelines } from '../../gpu/core/pipelineCache.ts'
import { isCancelled } from '../../session/engine/common.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { rasterPipelinesOver, takeRasterPipelines } from './visibilitySteps.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { SESSION_CLOSED } from '../../placement/engineSceneUpdates.ts'
import { entryOf } from '../../../../math/src/sequence/counts.ts'

/** The name the rebuild is tracked under (`heldCompiles`). */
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
 * held, its surface drawn with its last graph (`graphRastersHeld`). A program the device refuses
 * never comes: the record stays held, the object is refused its entry (`GRAPHS_REFUSED`), neither
 * drawn without its cutout or offset. What the set in place held goes
 * with it: its pipelines let go, the raster, the stages and the passes it replaced retired with the
 * image that may still bind them, the modules made of it going with the set (`rastersOwner`). The
 * classes of the resolve are asked after, over the set (`framePipelines.ts`); the transparent pass
 * takes the set when it builds its programs for the copies a session gains (`growth.ts`).
 * The set made holds the programs the session's surfaces wear alone (`liveSurfaces`): one no surface
 * wears any more — a graph edited away, a source let go — is left out, the modules made of the set
 * that held it going with that set; but while a record written in place is held, whose rows carry a
 * program the set in place holds, none is left out (`keep`). A program that leaves alone makes no
 * module again, and holds no frame.
 */
export function followGraphRasters(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  worn: Worn,
  keep = false,
) {
  const { vis } = rt,
    base = vis.rastersAside ?? vis.rasters,
    closures = limitOf(vis)
  // A closed session makes nothing again.
  if (isCancelled(rt.signal) || rastersHold(vis, base, worn.surfaces, closures)) return
  const live = liveSurfaces(rt, worn.surfaces)
  const next =
    keep || vis.materialTable.holding
      ? graphRastersOf(live, base, closures)
      : liveGraphRasters(live, base, closures)
  vis.rastersAside = next
  rt.diag.engineDiagnostic(
    'material-graph-rasters-late',
    'A graph joined the session: the modules that hold its masks and offsets are made aside, then swapped in',
    { pixelPrograms: next.pixelPrograms.length, offsets: next.offsets.length },
  )
  // One rebuild at a time: it takes the set aside as it stands when it begins a round, and rounds
  // again while it moved.
  if (vis.rasterRebuild) return
  // Its first round waits for the modules before it can end: it is in place before it clears itself.
  const rebuild = rebuildRasters(rt, device)
  vis.rasterRebuild = rebuild
  trackWhileLoading(device, rebuild, REBUILD)
}

/**
 * Whether the rasters in place hold the programs `surfaces` wear — those a value written in place
 * moves a surface onto, whose record is held until then (`../../materials/table/materialHold.ts`):
 * a row that carried a program the modules in place lack would be drawn without its cutout or its
 * offset, as each module chooses the program by its id, and a class of it made over them would lack
 * its offset (`shadeWpo`). Where they do not, the set holding them is made aside, the programs of the
 * set in place kept (`followGraphRasters`), no frame held: false until it is swapped in. While the
 * device refuses a set holding them (`rastersHold`) it stays false, no rebuild started again: the
 * record stays held, its surface drawn whole with its last graph.
 */
export function graphRastersHeld(rt: WebgpuPagesRuntime, surfaces: readonly GraphSurface[]) {
  const { vis } = rt,
    device = rt.gpu.device
  if (holdsPrograms(vis.rasters, surfaces, limitOf(vis))) return true
  if (device) followGraphRasters(rt, device, { surfaces }, true)
  return false
}

/** Whether a program `surfaces` wear that the rasters in place lack is one the device refused to make
 *  modules of (`WebgpuVisState.rastersRefused`): an object wearing it is refused its entry
 *  (`GRAPHS_REFUSED`), before it waits on anything else. */
export function graphsRefused({ vis }: WebgpuPagesRuntime, surfaces: Iterable<GraphSurface>) {
  const refused = vis.rastersRefused,
    closures = limitOf(vis)
  return (
    !!refused &&
    !holdsPrograms(vis.rasters, surfaces, closures) &&
    holdsPrograms(refused, surfaces, closures)
  )
}

/** Whether `set` holds the programs `surfaces` wear, or the last set the device refused to make
 *  modules of does (`WebgpuVisState.rastersRefused`): a rebuild for them would be refused again,
 *  every frame — the follow starts none. */
function rastersHold(
  vis: WebgpuPagesRuntime['vis'],
  set: GraphRasters,
  surfaces: Iterable<GraphSurface>,
  closures: number,
) {
  const refused = vis.rastersRefused
  return (
    holdsPrograms(set, surfaces, closures) ||
    (!!refused && holdsPrograms(refused, surfaces, closures))
  )
}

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
 * dropped for one that left them out —. A set holding them that the device refused ends the wait,
 * `GRAPHS_REFUSED` answered: the object stays outside the scene, never entering without the cutout
 * or offset the set in place lacks. A session closed meanwhile ends it at the next turn,
 * `SESSION_CLOSED` answered and no rebuild started again.
 */
export async function graphRastersJoined(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  worn: Worn,
): Promise<string | undefined> {
  const { vis } = rt
  for (;;) {
    if (holdsPrograms(vis.rasters, worn.surfaces, limitOf(vis))) return undefined
    if (isCancelled(rt.signal)) return SESSION_CLOSED
    if (graphsRefused(rt, worn.surfaces)) return GRAPHS_REFUSED
    followGraphRasters(rt, device, worn)
    const rebuild = vis.rasterRebuild
    if (!rebuild) return undefined
    await rebuild
  }
}

/** The set aside made and swapped in, round after round while it moved, until none is aside. A
 *  round whose set moved while it was made lets go of what it made. A refused round drops its set
 *  where it is still the one aside, and is kept (`WebgpuVisState.rastersRefused`): the set in place
 *  draws on, no rebuild starts again for the programs the refused set holds — a record held for them
 *  stays held, an object wearing them is refused —, and the next graph that joins beyond them makes
 *  one again; a set put aside meanwhile is made in the next round, and a set swapped in clears the
 *  mark. The rebuild leaves `rasterRebuild` in the step that finds none aside:
 *  a set put aside after starts its own. */
async function rebuildRasters(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const { vis } = rt
  try {
    for (let next = vis.rastersAside; next; next = vis.rastersAside) {
      const made = await rastersOver(rt, device, next).catch((error) => refused(rt, next, error))
      if (!made) continue
      if (vis.rastersAside !== next) {
        made.drop()
        continue
      }
      vis.rastersAside = undefined
      vis.rastersRefused = undefined
      made.swap()
      rt.run.gate.resourcesChanged(CAUSE.materialGraphs)
    }
  } finally {
    vis.rasterRebuild = undefined
  }
}

/** A round over `next` refused (`rebuildRasters`): kept and said, its set dropped where it is still
 *  the one aside; a session closed meanwhile keeps none aside. */
function refused(rt: WebgpuPagesRuntime, next: GraphRasters, error: unknown) {
  const { vis } = rt
  if (isCancelled(rt.signal)) {
    vis.rastersAside = undefined
    return
  }
  if (vis.rastersAside === next) vis.rastersAside = undefined
  vis.rastersRefused = next
  rt.diag.diagnosticFailure('material-graph-rebuild-refused', error)
}

/** Every reader's programs over `next`, made aside (`followGraphRasters`): `swap` puts the set in
 *  place with them, `drop` lets them go. A session closed meanwhile keeps none. */
async function rastersOver(rt: WebgpuPagesRuntime, device: GPUDevice, next: GraphRasters) {
  const { vis } = rt,
    variant = rt.context?.diagnosticGpuVariant,
    masks = cameraMasks(next)
  const visModule = await createVisModule(
    device,
    variant,
    rt.setup.clipping,
    masks,
    visibilityWpo(next),
  )
  const raster = await rasterPipelinesOver(
    rt,
    device,
    { visModule, visBindGroupLayout: vis.visBindGroupLayout! },
    variant,
    maskMovesDepth(masks),
    next,
  )
  let temporal: Awaited<ReturnType<typeof temporalAside>> | undefined
  const drop = () => {
    releasePipelines(raster.raster)
    temporal?.drop()
  }
  try {
    const reach = { displaced: tessellationDrawable(rt), strands: hairWanted(rt) }
    ;[temporal] = await Promise.all([
      temporalAside(rt, device, next.offsets, reach),
      Promise.allSettled(readerCompiles(rt, device, next)),
    ])
    rt.signal.throwIfAborted()
  } catch (error) {
    drop()
    throw error
  }
  return {
    drop,
    swap() {
      takeRasterPipelines(vis, raster)
      vis.rasters = next
      temporal?.swap()
    },
  }
}

/** The compiles of the programs the readers of the set ask over `next` beside the visibility
 *  raster's and the temporal pass's (`rastersOver`), each started off the frame, none asked: the
 *  software raster's, its tessellation's where the image may tessellate, the shadow maps'. A refused
 *  one is waited for as one landed: what binds it draws without it, as it would have. */
function readerCompiles(rt: WebgpuPagesRuntime, device: GPUDevice, next: GraphRasters) {
  const compiles: Promise<unknown>[] = rasterStagesOf(device, next).map((stage) => stage.prepare())
  if (tessellationDrawable(rt))
    for (const kernel of tessellationPrograms(device, !!rt.setup.clipping, next) ?? [])
      compiles.push(kernel.prepare())
  for (const compile of shadowsCode()?.rastersCompiles(rt, device, next) ?? [])
    compiles.push(compile)
  return compiles
}
