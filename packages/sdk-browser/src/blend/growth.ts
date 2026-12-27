/**
 * THE TRANSPARENT PASS TAKES THE BLENDED AND TRANSMISSIVE COPIES OF A SOURCE ADDED TO THE SESSION
 * (`addPlacements`). What the open built once for the copies it held — the items, the
 * table of transparent clusters and the compaction that filters it, the occlusion test, the
 * kernels' buffers — is made for the copies a session gains by the open's own functions, run on
 * them: their items follow the held ones (`prepareWebgpuBlend`), their entries follow the table's
 * (`TransparentTable.append`), the buffers a full table outgrew are made once as long
 * (`TransparentCompaction.grow`, the occlusion's `grow`), and the kernels, compiled
 * once, are mounted again over the items (`mountBlendResources`).
 *
 * A session opened without a transmissive surface is granted the transmissive stages by the open's
 * own function when the first copies that bring one arrive (`grantTransmission`).
 *
 * Two steps, as the roots of the same source join the cut: the kernels the session never needed
 * are compiled before (`prepareBlendGrowth`, which waits for the device), and the items and tables
 * join in one step between two images, once the roots hold their packed ranks (`growBlend`).
 *
 * Cost of one source of B' items bringing E' table entries: O(B' + E') for the items, the table and
 * its compaction, the buffers sized by the entries copied once when a doubling is due (amortised
 * O(1) an entry); the blended items the session holds are written once more (O(B) words) with the
 * scene buffers mounted again over them.
 */
import type { BlendCopy } from '../geometry/cluster/blendCopyContract.ts'
import { limitOf } from '../materials/closures/closureLimit.ts'
import type { PageRec, ClusterRoot } from '../geometry/selection/types.ts'
import { loadUnpaged } from '../gpu/core/positions.ts'
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import {
  prepareTransparentOcclusion,
  growTransparentOcclusion,
} from './transparent/occlusionHost.ts'
import { createTransparentCompaction } from './transparent/compact.ts'
import { updateTransparentSpan } from './transparent/spans.ts'
import { buildBlendPipelines } from '../frame/prepare/visibilitySteps.ts'
import { prepareWebgpuBlend } from './prepare.ts'
import { graphProgramsOf } from './graphWgsl.ts'
import {
  reachedBy,
  cloudFogOf,
  fogVertexOf,
  coversTranslucentShadow,
  translucentShadowOf,
} from './pipelines.ts'
import {
  contactShadowsOf,
  translucentLightVolumeOf,
} from '../materials/surface/blendLightSource.ts'
import { readThinWaterSetting } from '../../../sdk-core/src/contracts/thinWaterOptions.ts'
import { composeItems } from '../placement/compose/gpuCompose.ts'
import { mountBlendResources, prepareBlendKernels } from './resources.ts'
import { prepareJoiningStages, prepareLayerStages } from './frontPass.ts'
import { lobedSurface } from './items.ts'
import { joinsResponsive } from '../frame/prepare/responsiveTarget.ts'
import { pickKeyOf, worldVariant } from '../frame/prepare/contractLight.ts'
import { sameVariant, type BlendVariant } from './variant.ts'
import { CAUSE } from '../diagnostic/why/names.ts'
import { stageVariant } from '../diagnostic/experiments/gpuVariant.ts'

/** Why the transparent pass cannot take a surface where the session stands, said by name; none
 *  when it can. */
export function blendRefusal(rt: WebgpuPagesRuntime) {
  return rt.vis.blendPipelines ? undefined : 'a session whose blend pipelines were refused'
}

const transmits = (copy: BlendCopy) => copy.surface.transmission > 0

/** What the blend's programs are built over for the copies a session gains: the items it holds, and
 *  theirs. */
const itemsOf = (rt: WebgpuPagesRuntime, copies: readonly BlendCopy[]) => [
  ...rt.blendState.blendGpu,
  ...copies.map((copy) => ({ surface: copy.surface, transmissive: transmits(copy) })),
]

/** The blend programs built again over `items`, in the feedback variant in place when they land: one
 *  swapped meanwhile — a texture came or went (`followFeedback`) — builds them again, or their
 *  pipelines would not match the pass. None when the device refuses them. */
async function buildGranted(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  items: ReturnType<typeof itemsOf>,
  holdsTransmission?: boolean,
  world?: BlendVariant,
) {
  const { vis } = rt
  let built: Awaited<ReturnType<typeof buildBlendPipelines>>, feedback: boolean
  do {
    feedback = vis.writesFeedback
    // Programs built for another verdict of the object shadow or the sorting switch are made on the layouts of that verdict, not the session's.
    built = await buildBlendPipelines(
      rt,
      device,
      items,
      world === undefined ? vis.blendBindGroupLayout : undefined,
      holdsTransmission,
      world,
    )
  } while (built && feedback !== vis.writesFeedback)
  return built
}

/** Whether the water programs in place are the variant the world asks: with the cut where it holds an exclusion volume, else without
 *  (`blendContext`, `BlendVariant.exclusion`); true where there are no water programs. */
const followsExclusion = (rt: WebgpuPagesRuntime) => {
  const water = rt.vis.blendPipelines?.water
  return !water || water.exclusion === worldVariant(rt).exclusion
}

/** The runtimes whose programs are being built again for the world, by the build in flight (what a barrier waits for, `blendWorldLanding`),
 *  and the variant a refused build was made for (not made again until the plan or the verdict changes, or programs that no longer draw
 *  the items as they are mark the runtime again, `followBlendGraphs`). */
const following = new WeakMap<WebgpuPagesRuntime, Promise<void>>()
const refusedFor = new WeakMap<WebgpuPagesRuntime, { asks: BlendVariant; plan: number }>()

/** The programs the world asks built again for it (`followBlendWorld`, started here where no image has yet), for a barrier to wait for: the
 *  image it ends on is drawn with them — the layers the sorting switch turned on sorts, sorted. None where those in place follow the world. */
export function blendWorldLanding(rt: WebgpuPagesRuntime) {
  const device = rt.gpu.device
  if (device) followBlendWorld(rt, device)
  // A build that throws fails no barrier (`buildBlendPipelines` says it): the image is then drawn with the programs in place.
  return following.get(rt)?.catch(() => undefined)
}

/** The runtimes whose blend programs may no longer draw the items they hold as they now are
 *  (`followBlendGraphs`, `growBlend`): checked again at the next image's entry
 *  (`followBlendWorld`). */
const uncovered = new WeakSet<WebgpuPagesRuntime>()

/** The programs of `rt` checked against its items at the next image's entry (`covered`), and
 *  built again over them where they no longer draw them: a build refused before, made for the items
 *  as they were, is no answer for those that took new values or joined since. */
function checkCoverage(rt: WebgpuPagesRuntime) {
  uncovered.add(rt)
  refusedFor.delete(rt)
}

/** Whether the programs of `rt` draw the items it holds as they are, as far as is known: those of a
 *  runtime marked (`uncovered`) checked once more (`programsCover`), the mark dropped once they do. */
function covered(rt: WebgpuPagesRuntime) {
  if (!uncovered.has(rt)) return true
  if (!programsCover(rt, rt.blendState.blendGpu)) return false
  uncovered.delete(rt)
  return true
}

/**
 * Surfaces whose rows took new values in place (`MaterialTable.followReleased`): where one of them is
 * an item the transparent pass holds, its programs are checked against the items at the next image's
 * entry and built again over them where they no longer draw them (`followBlendWorld`) — a graph a
 * blended surface came to wear once the material graph's compiler arrived, which it joined without
 * (`../materials/table/materialTable.ts`, `followCompiled`), drawn by programs that hold it.
 */
export function followBlendGraphs(rt: WebgpuPagesRuntime, surfaces: ReadonlySet<object>) {
  const items = rt.blendState.blendGpu
  for (let at = 0; at < items.length; at++)
    if (surfaces.has(items[at].surface)) return checkCoverage(rt)
}

/**
 * Keeps the programs in step with the world, at an image's entry: a water exclusion volume that appears or goes while the session runs, or the switch
 * `translucentObjectShadows` or `sortedTranslucentPixels` turned on or off, asks the programs built again over the items the session holds (`buildGranted`), off the
 * frame, the transmissive stages it holds kept, the programs in place drawing meanwhile (no frame is held: the layers sorted by a switch turned off are drawn
 * blended at once, `oitAsked`). A change of either switch builds the group layouts again with them (the read's bindings are in the layouts of the programs that
 * read, their form following the sorting's), and the groups are listed again (`voidStaleBlendGroups`). They land only if nothing replaced the programs meanwhile (a feedback variant, a grant,
 * a drop): else they are asked again at the next image, and the image is drawn again once they are in place.
 * The feedback variant compiling aside waits for its install, which carries the verdict it was built for (`followFeedback`). So are
 * programs that no longer draw the items as they are (`followBlendGraphs`), built again over them the same way.
 */
export function followBlendWorld(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const { vis, blendState } = rt,
    before = vis.blendPipelines
  // The cheap answers first — a build in flight, a feedback variant aside, a build refused at this plan for the variant the world asks —:
  // the coverage, which reads every item's program (`covered`), is checked only where none answers.
  if (!before || following.has(rt) || vis.feedbackAside) return
  const plan = blendState.planPass,
    refused = refusedFor.get(rt),
    asks = worldVariant(rt)
  if (refused && refused.plan === plan && sameVariant(refused.asks, asks)) return
  // The programs in place are the variant the world asks — the water's cut left out where there are
  // no water programs, which hold none to follow: theirs is made with the programs' variant
  // (`pipelines.ts`) — and draw the items as they are.
  if (sameVariant(before.world, asks, !!before.water) && covered(rt)) return
  const work = buildGranted(
    rt,
    device,
    blendState.blendGpu,
    !!before.transmission,
    // The layouts change with the object shadow or the sorting alone: the cut leaves them as they are.
    sameVariant(before.world, asks, false) ? undefined : asks,
  )
    .then((built) => {
      if (!built) refusedFor.set(rt, { asks, plan })
      else if (vis.blendPipelines === before && !vis.feedbackAside) {
        vis.blendPipelines = built.blendPipelines
        vis.blendBindGroupLayout = built.blendBindGroupLayout
      }
      // Installed, or replaced meanwhile and asked again: the image is drawn again.
      if (built) rt.run.gate.resourcesChanged(CAUSE.blendPipelines)
    })
    .finally(() => following.delete(rt))
  following.set(rt, work)
}

/**
 * The transmissive stages of a session opened without a transmissive surface, made for the first
 * copies that bring one by the open's own function (`buildBlendPipelines`): the blend programs are
 * built again with the transmissive stages in their module. A refracting copy's distortion targets
 * are asked of the frame as any target is (`holdsRefraction`, `targetsFit`), and it joins once they
 * are in place (`waitsForRefraction`). False when the device refuses the programs.
 */
async function grantTransmission(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  copies: readonly BlendCopy[],
) {
  const { vis } = rt
  const built = await buildGranted(rt, device, itemsOf(rt, copies))
  if (!built?.blendPipelines.transmission) return false
  // Granted meanwhile by another source: those stages stay.
  if (vis.blendPipelines?.transmission) return true
  vis.blendPipelines = built.blendPipelines
  return true
}

/** Whether the blend programs in place draw `items` as they are built for them (`grantGraphs`): they
 *  hold the programs of the graphs the items wear, and read what the items ask of the clouds, the
 *  fog, the contact shadows, the translucent light volume, the water and the shadows. */
function programsCover(rt: WebgpuPagesRuntime, items: ReturnType<typeof itemsOf>) {
  const programs = rt.vis.blendPipelines,
    held = new Set(programs?.graphs)
  const reads = programs?.reads
  return (
    graphProgramsOf(items, limitOf(rt.vis)).every((program) => held.has(program.id)) &&
    (!!reads?.clouds || !cloudFogOf(items)) &&
    (!!reads?.fog || !fogVertexOf(items)) &&
    (!!programs?.scene?.contact || !contactShadowsOf(items)) &&
    (!!programs?.translucentLightVolume || !translucentLightVolumeOf(items)) &&
    (!!programs?.water || !items.some((item) => item.surface.water)) &&
    followsExclusion(rt) &&
    coversTranslucentShadow(
      programs?.translucentShadow,
      translucentShadowOf(
        items,
        readThinWaterSetting(rt, 'thinWaterShadersSupportPagedShadowFiltering'),
      ),
    )
  )
}

/**
 * The blend programs of a session that holds none of the graphs the copies wear, made again with
 * theirs in their modules (`graphProgramsOf`), as the transmissive stages are granted: the programs
 * a graph's functions are in are compiled for the graphs of the items the session was opened with.
 * So are those of a session whose programs do not read the clouds per vertex, when a copy wears a
 * material that receives the clouds in its fog (`cloudFogOf`); those that do not lay the fog per vertex, when a
 * copy wears a surface whose fog is (`fogVertexOf`); those that do not hold the contact shadows' code, when a copy wears a
 * material that has the lights cast them on it (`contactShadowsOf`); those that do not read the
 * translucent light volume, when a copy wears a material lit from it (`translucentLightVolumeOf`); those
 * without the thin water's stage, when a copy wears a water material; and those
 * whose code of the shadows a surface reads lacks what a copy asks (`coversTranslucentShadow`).
 * False when the device refuses the programs.
 */
async function grantGraphs(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  copies: readonly BlendCopy[],
) {
  const { vis } = rt,
    items = itemsOf(rt, copies)
  if (programsCover(rt, items)) return true
  const built = await buildGranted(rt, device, items)
  if (!built) return false
  vis.blendPipelines = built.blendPipelines
  return true
}

/** A copy that refracts: a transmissive surface that declares its ior (`refracts`). */
const refracts = (copy: BlendCopy) => transmits(copy) && copy.surface.refracts

/** Whether the copies wait for the distortion's targets, which only a refracting surface needs:
 *  the frame is asked for them (`refractGranted`, `holdsRefraction`) as it asks any target. */
export function waitsForRefraction(rt: WebgpuPagesRuntime, copies: readonly BlendCopy[]) {
  if (rt.gpu.backdrop?.active || !copies.some(refracts)) return false
  rt.blendState.refractGranted = true
  return true
}

/** Whether the copies wait for the transparents' front layer: a texel in a session opened without a
 *  blend (`createFrontLayer`), remade full size by the frame's targets (`targetsFit`). */
export const waitsForFrontDepth = (rt: WebgpuPagesRuntime, copies: readonly BlendCopy[]) =>
  copies.length > 0 && !rt.gpu.reflection?.front.wanted

/** The compaction, and the occlusion test over it, made on an empty table: the copies' entries
 *  join it with the rest (`growBlend`). False when the device refuses the kernels. */
function mountTransparent(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const { blendState } = rt
  return (blendState.mounting ??= (async () => {
    blendState.compaction ??= await createTransparentCompaction(device, blendState.table!)
    if (!blendState.compaction?.encode) return false
    if (!blendState.occlusion) await prepareTransparentOcclusion(rt, device)
    return true
  })().finally(() => (blendState.mounting = undefined)))
}

/**
 * THE ENTRY OF A LAYER: the copies do not join the pass before the programs that draw them are compiled, as a render proxy is not created while its pipeline states precache.
 * The lights' key the frame will light them with is the one they are drawn with, read as `askBlendReach` reads it (`pickKeyOf`, kept over the waits), their lobes from
 * their surfaces (`lobedSurface`); the program of that key is made, then
 * it is widened by the scope the copies bring (`reachedBy`, their modes and what they need: the display layers, the holdout, the responsiveness, the transmission) and
 * everything that scope reaches is compiled with no frame waiting (`BlendModePipelines.prepare`) in every program, with the stages their first image binds and the programs of the translucency targets that hold them (`prepareJoiningStages`). The frames then find it made when the scene's reach widens (`reach`).
 */
async function layersCompiled(rt: WebgpuPagesRuntime, copies: readonly BlendCopy[]) {
  const { blendPipelines } = rt.vis
  if (!blendPipelines) return
  const lobed =
      rt.blendState.lobed || copies.some((copy) => lobedSurface(copy.surface, limitOf(rt.vis))),
    key = { ...pickKeyOf(rt) }
  await blendPipelines.litAwaited(key, lobed)
  // Responsive where these mark (`joinsResponsive`): the items held, the programs are compiled for
  // already, every build and every write of their records widening them by them
  // (`programsResponsive`, `refreshBlendScene`).
  const responsive = joinsResponsive(rt, copies),
    widened = reachedBy(
      itemsOf(rt, copies),
      responsive,
      stageVariant(rt.context.diagnosticGpuVariant),
    )
  // The program prepared is its own once landed; where it and its stand-in were refused, the one the pass draws with.
  await Promise.all([
    blendPipelines.lit(key, lobed).prepare(widened),
    prepareJoiningStages(rt, copies),
  ])
}

/**
 * What the copies need compiled before they join: the vertices of their pages no quantized page
 * covers (`loadUnpaged`), the kernels of the transparent pass, the compaction and the occlusion
 * test — none for a source that brings no copy, which draws in no pass of them —, the programs
 * their own surfaces name started first, beside the blend programs' (`prepareLayerStages`). False
 * when the device refuses a kernel, the source then being refused (the next opening is told by
 * name).
 */
export async function prepareBlendGrowth(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  copies: readonly BlendCopy[],
  pages: readonly PageRec[],
) {
  await loadUnpaged(pages)
  if (!copies.length) return true
  // Started, not awaited: `layersCompiled` awaits them with the stages their first image binds.
  void prepareLayerStages(rt, copies).catch(() => undefined)
  await prepareBlendKernels(rt, device)
  if (
    copies.some(transmits) &&
    !rt.vis.blendPipelines?.transmission &&
    !(await grantTransmission(rt, device, copies))
  )
    return false
  if (!(await grantGraphs(rt, device, copies))) return false
  // The layers' programs are compiled before they join: the frames wait for none of them.
  await layersCompiled(rt, copies).catch(() => undefined)
  // The blend pass writes a front depth a pixel and its layers into the translucency targets: those
  // are made for it before the copies join (`sceneBlends`, `waitsForFrontDepth`), once the programs
  // they run are compiled (`prepareJoiningStages`), so the frame that makes them holds no image.
  rt.blendState.frontGranted = true
  if (rt.blendState.compaction?.encode) return true
  return mountTransparent(rt, device)
}

/** The span of each entry from `first` on, read from the pool: a page of an address it holds already
 *  is named by no arrival, which would give it. */
export function readSpans(rt: WebgpuPagesRuntime, first: number) {
  const { table } = rt.blendState
  for (let entry = first; entry < table!.length; entry++) {
    const page = table!.pageOfEntry[entry]
    if (page >= 0) updateTransparentSpan(rt, page, rt.layout.clusters.offsetOf(page))
  }
}

/**
 * The copies join the pass: items, the table's entries for the pages of `roots` — ranked
 * from packed rank `base` on —, the compaction and the occlusion test made to hold them, and the
 * scene buffers over all of the items. One step, between two images.
 */
export function growBlend(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  copies: readonly BlendCopy[],
  roots: readonly ClusterRoot<PageRec>[],
  base: number,
) {
  const { blendState } = rt,
    held = blendState.blendGpu.length
  blendState.transmissive = prepareWebgpuBlend(copies, blendState)
  const added = blendState.blendGpu.slice(held)
  // An item made on a row a parent composes reads it composed from its first image.
  composeItems(rt, added)
  const { table } = blendState
  if (table) {
    const first = table.length
    table.append(roots, base, added)
    readSpans(rt, first)
    blendState.compaction?.grow()
    // The identity of the entries it gained is written at the next diagnostic image.
    blendState.diagnosticMode = undefined
    growTransparentOcclusion(rt)
  }
  mountBlendResources(rt, device)
  // A graph a copy's surface took while it joined — the compiler arrived after its programs were
  // granted (`prepareBlendGrowth`) — marked no item (`followBlendGraphs`): the coverage is checked
  // once, at the next image's entry.
  if (added.length) checkCoverage(rt)
}
