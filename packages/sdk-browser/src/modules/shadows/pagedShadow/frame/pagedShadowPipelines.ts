// The shadow maps' pipelines: those the preparation makes for the scene's first set, those the
// code's ask makes after a session's first image, and those a frame of the plan (`pagedShadowPlan.ts`)
// waits for or swaps in over a set's layout.
import { denoiseStages, penumbraStages, prepareDenoise } from '../denoise/denoisePass.ts'
import { maskDenoiseIterations } from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowLightMaps.ts'
import type { DenoiseKind } from '../../../../lighting/shadows/pagedShadow/denoise/denoiseHeld.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import {
  maskLightsOf,
  type MaskCounts,
  pagedShadowFirstPersonActive,
  planMapSettings,
  setMoveHolding,
  pagedShadowMapSettings,
} from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowMapSettings.ts'
import {
  shadowsAsked,
  shadowsOn,
  tracesTranslucent,
} from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowGates.ts'
import {
  pagedShadowSunLevels,
  type PagedShadowMapSettings,
} from '../../../../lighting/shadows/pagedShadow/mapSettings.ts'
import { type EnginePagedShadow, pagedShadowCountersOn } from './enginePagedShadow.ts'
import {
  pagedShadowSunsRayless,
  writeDenoiseIterations,
} from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowLightMaps.ts'
import { pagedShadowCastPipes } from '../invalidation/castStale.ts'
import { viewMarking, pagedShadowMarkingPipes } from '../markingPass.ts'
import { pagedShadowPageManagementPipes } from '../pageManagementPass.ts'
import { pagedShadowOcclusionPipes } from '../occlusion/occlusionPass.ts'
import {
  pagedShadowRasterPipe,
  pagedShadowRenderComputePipes,
  pagedShadowRenderCullPipes,
  pagedShadowSoftwarePipes,
} from '../render/renderPipes.ts'
import { pagedShadowDescentPipes } from '../traversal/traversalPass.ts'
import { pagedShadowThrottleStages } from '../throttle.ts'
import {
  pagedShadowCountsClusters,
  pagedShadowThrottled,
} from '../../../../lighting/shadows/pagedShadow/throttleRules.ts'
import type { PagedShadowLayout } from '../../../../lighting/shadows/pagedShadow/layout.ts'
import type { GraphRasters } from '../../../../materials/graph/graphRasters.ts'
import {
  type CompiledTiers,
  pagedShadowRenderTiersDrawn,
  pagedShadowViewsLaid,
} from '../../../../lighting/shadows/pagedShadow/bytes/renderBytes.ts'
import { voxelsPresent } from '../../../../visibility/passes/slotWalk.ts'
import {
  compileOf,
  compilesOf,
  listSwapped,
  stageSwapped,
  type PreparedPipeline,
} from '../../../../lighting/deferred/fullscreen.ts'
import { marksWater, type PagedShadowViewMarking } from './pagedShadowFrontLayer.ts'
import {
  localsPipeline,
  pipelinesFor,
  sunDisksPass,
  pagedShadowProjectionStages,
  pagedShadowSunDisksStages,
} from '../projection/projectionPipelines.ts'
import type { OnePassVariant } from './pagedShadowAskProjection.ts'
import { onePassMaskFormat } from '../../../../lighting/shadows/pagedShadow/projection/maskFormat.ts'
import type { ShadowValues } from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import {
  castingLights,
  frameLights,
  sunSourceRadius,
} from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowCastingLights.ts'
import {
  pagedShadowFirstSetLayout,
  pagedShadowReserveSetLayout,
} from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowBeside.ts'
import { castDiffStages } from '../../../../lighting/shadows/casters/castDiff.ts'
import { casterDecode } from '../../../../lighting/shadows/casters/casterFeed.ts'
import { atlasStages, atlasTiers } from '../../classic/atlas/atlasRaster.ts'
import { compiledOrSwapped, firstImageShown } from '../../../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../../../../diagnostic/why/names.ts'

/**
 * The shadow maps' pipelines for the set the scene's casting lights are first granted
 * (`pagedShadowFirstSetLayout`: their maps at the pool the view asks), described here and compiled off the
 * thread before the first frame (`prepareShadowPipelines` awaits the compiles returned): every
 * compute pipe of the passes (`pagedShadowComputePipe`), the raster's render pipeline on the shadow page
 * group, the projection's opaque pipelines, the diff of the instances' boxes (`castDiffStages`) and the decode of the casters (`casterDecode`). That frame compiles
 * none of them unless the budget grants a smaller pool, or other lights a larger set. Nothing while
 * no light casts (`prepareReservePagedShadowPipelines`), nor for a view that draws no shadow
 * (`shadowsAsked`: a raw view plans no map).
 */
export function preparePagedShadowPipelines(rt: WebgpuPagesRuntime, device: GPUDevice) {
  if (!shadowsAsked(rt) || !castingLights(rt)) return []
  return compilePagedShadowPipelines(rt, device, firstSetLayout(rt))
}

/** The layout of the first set of the casting lights of `rt`. */
const firstSetLayout = (rt: WebgpuPagesRuntime) =>
  pagedShadowFirstSetLayout(rt, frameLights(rt, 'reserve'))

/** The layout of the reserve of `rt`: the one sun its page adds. */
const reserveSetLayout = (rt: WebgpuPagesRuntime) =>
  pagedShadowReserveSetLayout(rt, pagedShadowSunLevels(pagedShadowMapSettings(rt).shadows))

/**
 * The same pipelines for a scene with no casting light yet, where the shadows are on and the view may draw one (`shadowsAsked`): laid out for the one sun its page adds (`pagedShadowReserveSetLayout`), since they depend on the set's
 * layout and on no particular lamp. The first frame of that sun compiles none unless its first set is two suns or more, local lights alone, or a pool the budget grants smaller.
 */
export function prepareReservePagedShadowPipelines(rt: WebgpuPagesRuntime, device: GPUDevice) {
  if (!shadowsAsked(rt) || castingLights(rt) || !shadowsOn(rt)) return []
  return compilePagedShadowPipelines(rt, device, reserveSetLayout(rt))
}

/** The same pipelines for a session whose lights may take a shadow (`shadowsWanted`) after its
 *  first image, while its shadows wait for them (`shadowsOn` false): those of its casting lights'
 *  first set, else the reserve's, as its preparation would have made them (`preparePagedShadowPipelines`,
 *  `prepareReservePagedShadowPipelines`), asked by the code's ask (`askShadowPrograms`). */
export function wantedPagedShadowPipelines(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const layout = castingLights(rt, true) ? firstSetLayout(rt) : reserveSetLayout(rt)
  return compilePagedShadowPipelines(rt, device, layout)
}

/** Whether a sun of a disk casts, or no light does yet: the reserve's is a sun (`reserveSetLayout`). */
function diskSunCasts({ lights: { store } }: WebgpuPagesRuntime) {
  if (store.shadowedSuns + store.shadowedLocals === 0) return true
  for (let slot = 0; slot < store.count; slot++) {
    const light = store.light(store.ids[slot])
    if (light?.kind === 'directional' && light.castsShadow && sunSourceRadius(light) > 0)
      return true
  }
  return false
}

/** Whether an image under `shadows` reads the suns' disks over `layout`: a sun has one, over virtual maps whose suns trace no ray. */
const readsSunDisks = (rt: WebgpuPagesRuntime, layout: PagedShadowLayout, shadows: ShadowValues) =>
  !layout.classic && pagedShadowSunsRayless(shadows) && diskSunCasts(rt)

/** What reads the suns' disks over `layout` (`encodeSunDisks`): their pass and the kernels that list its tiles, where they are read
 *  (`readsSunDisks`) at the session's own settings, not those a frame is still planned with. A set waits
 *  for them so that its first image draws no penumbra hard, landed or refused; no frame does (`framePipelinesCompiled`). */
function diskStages(rt: WebgpuPagesRuntime, device: GPUDevice, layout: PagedShadowLayout) {
  const { shadows } = pagedShadowMapSettings(rt)
  if (!readsSunDisks(rt, layout, shadows)) return []
  const firstPerson = pagedShadowFirstPersonActive(rt, shadows)
  return [
    ...pagedShadowSunDisksStages(device, layout, tracesTranslucent(rt), firstPerson),
    ...penumbraStages(device),
  ]
}

/** Whether the suns of the set `pagedShadow` may take the first-person clipmap its scene asks (`pagedShadowFirstPersonActive`): once
 *  the pass that reads their disks beside it is compiled or refused, swapped in meanwhile (`stageSwapped`) — a clipmap taken before
 *  would leave every penumbra of the image to the filtered read. One taken already is kept. */
export function firstPersonLanded(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  { res: { layout }, state: { maps } }: Pick<EnginePagedShadow, 'res' | 'state'>,
) {
  if (maps.firstPerson?.active || !readsSunDisks(rt, layout, maps.shadows)) return true
  const { pipeline } = sunDisksPass(pipelinesFor(device, layout), 'opaqueFirstPerson')
  return stageSwapped(device, pipeline, rt.run.gate) || pipeline.refused
}

/** The compiles of every shadow pipeline over `layout` not compiled yet (`compileOf`), under the
 *  settings the maps are planned with (`planMapSettings`), the projection's mask format among them:
 *  none where every one is, nor without the shadow page group. */
function compilePagedShadowPipelines(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  layout: PagedShadowLayout,
) {
  const pageLayout = rt.lights.pageLayout
  if (!pageLayout) return []
  const { shadows } = planMapSettings(rt)
  const maskFormat = onePassMaskFormat(shadows.shadowOnePassProjectionMaxLightsPerPixel)
  const marking = viewMarking(shadows)
  const denoised: DenoiseKind[] = []
  // The kinds of light the image filters: none for one that traces no ray.
  const passes = { suns: 0, locals: 0 }
  writeDenoiseIterations(shadows, passes)
  if (passes.suns) denoised.push('sun')
  if (passes.locals) denoised.push('light', maskFormat)
  return [
    ...framePipelines(rt, device, layout, pageLayout, false, marking).map(compileOf),
    ...(pagedShadowThrottled(shadows)
      ? throttledPipelines(rt, device, layout, marking).map(compileOf)
      : []),
    // The suns' pass over the nearest translucent layer where its shadow is traced: compiled with the opaque one, never a frame's.
    ...pagedShadowProjectionStages(device, layout, maskFormat, tracesTranslucent(rt)).map(
      compileOf,
    ),
    // The suns' disks, whatever the denoise's switch says.
    ...diskStages(rt, device, layout).map(compileOf),
    // One call for every kind: the kernels the kinds share are asked once.
    ...(prepareDenoise(device, denoised) ?? []),
    // The diff's kernels are the frame's passes' (`castDiffStages`), asked with them.
    ...casterDecode(device).stages.map(compileOf),
  ].filter((compile): compile is Promise<undefined> => compile !== undefined)
}

/** The programs of the marking `marking` the image can run: with the translucent front layer's marks
 *  or not, with the water's or not (`waters`, the pixels' marking alone), and whether it is from the
 *  froxels. */
function markingVariants(rt: WebgpuPagesRuntime, marking: PagedShadowViewMarking) {
  const froxels = marking === 'froxels'
  return {
    fronts: tracesTranslucent(rt) ? [false, true] : [false],
    waters: marksWater(rt, marking) && !froxels ? [false, true] : [false],
    froxels,
  }
}

/** The programs of a frame the compute throttle runs beside the plain ones: the marking that reads
 *  each map's own bias, the cull that counts the clusters per map, and the two kernels. */
function throttledPipelines(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  layout: PagedShadowLayout,
  viewMarks: PagedShadowViewMarking,
) {
  const marking = pagedShadowMarkingPipes(device, layout),
    culls = pagedShadowRenderCullPipes(device, layout, true)
  const { fronts, froxels, waters } = markingVariants(rt, viewMarks)
  return [
    ...fronts.flatMap((front) => waters.map((water) => marking.pixels(front, water, true))),
    ...(froxels ? [marking.froxelMark(true)] : []),
    culls.cull,
    ...(layout.occlusion ? [culls.cullFirst, culls.cullSecond, culls.cullPost] : []),
  ]
    .map((pipe) => pipe.prepared)
    .concat(pagedShadowThrottleStages(device))
}

/** What the throttle's programs were last found compiled for (`throttleOn`). */
interface ThrottleReady {
  translucent: boolean
  froxels: boolean
  water: boolean
}
const throttleReadyFor = new WeakMap<PagedShadowLayout, ThrottleReady>()

/** Whether the settings `maps` ask the compute throttle and every program it implies is compiled,
 *  each not yet asked now: the frame goes unthrottled until then, the shadows planned all the same. */
export function throttleOn(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  layout: PagedShadowLayout,
  maps: PagedShadowMapSettings,
) {
  if (!pagedShadowThrottled(maps.shadows) && !pagedShadowCountsClusters(rt, maps.shadows))
    return false
  // Compared in place: a frame whose programs stand as found makes no record.
  const marking = viewMarking(maps.shadows)
  const translucent = tracesTranslucent(rt),
    froxels = marking === 'froxels',
    water = marksWater(rt, marking)
  const known = throttleReadyFor.get(layout)
  if (
    known &&
    known.translucent === translucent &&
    known.froxels === froxels &&
    known.water === water
  )
    return true
  if (!listSwapped(device, throttledPipelines(rt, device, layout, marking), rt.run.gate))
    return false
  throttleReadyFor.set(layout, { translucent, froxels, water })
  return true
}

/** The pipelines of the frame's passes over `layout`: every compute pipe of the marking (the view's
 *  `viewMarks`), the page management, the descent, the cull, the bin, the software raster and the
 *  stale, the raster's one-sided and two-sided tiers — made from the start, so a first double-sided
 *  material waits for no compile — and the voxel rows' where the session holds voxel bricks
 *  (`voxels`). */
function framePipelines(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  layout: PagedShadowLayout,
  pageLayout: GPUBindGroupLayout,
  voxels: boolean,
  viewMarks: PagedShadowViewMarking,
  rasters: GraphRasters = rt.vis.rasters,
) {
  const marking = pagedShadowMarkingPipes(device, layout),
    render = pagedShadowRenderComputePipes(device, layout)
  const casts = pagedShadowCastPipes(device, layout)
  const { fronts, froxels, waters } = markingVariants(rt, viewMarks)
  const raster = pagedShadowRasterPipe(device, layout, pageLayout, rasters)
  const pipes = [
    casts.args,
    casts.stale,
    marking.clear('requests'),
    marking.clear('receiver'),
    marking.rasterMarks(),
    marking.rect(),
    marking.clear('tables'),
    marking.prune(),
    marking.coarse(),
    // The programs of the pixel pass the image can run: the one that also marks the translucent front
    // layer, where the project traces their shadow, and the ones that mark the water's surface, drawn
    // ahead of the lights where the scene has water.
    ...fronts.flatMap((front) => waters.map((water) => marking.pixels(front, water))),
    // The classic maps' marking of the pages their fixed resolutions take (`viewMarking` 'dense').
    ...(layout.classic ? [marking.dense()] : []),
    ...Object.values(
      pagedShadowPageManagementPipes(device, layout, pagedShadowCountersOn(device)),
    ).map(({ pipe }) => pipe),
    // The one-sided tiers alone: the others compile the first time a table holds a row of theirs.
    ...[render.candidates, render.candidatesDone, render.views, render.cull, render.bin],
    // The views the software raster reads where it binds no projection data (`pagedShadowViewsLaid`).
    ...(pagedShadowViewsLaid(device) ? [render.layViews] : []),
    // The software half of the raster, on the session's graphs as the raster's tiers.
    ...Object.values(pagedShadowSoftwarePipes(device, layout, rasters)),
    // The shadow views' descent.
    ...descentPipes(device, layout),
    ...Object.values(render.args),
    // The occlusion's culls and its pyramid's build, where the set takes it.
    ...(layout.occlusion
      ? [
          ...[render.cullFirst, render.cullSecond, render.cullPost, render.candidatesPostDone],
          ...Object.values(pagedShadowOcclusionPipes(device, layout)),
        ]
      : []),
    // The froxels' marking, where the setting takes it, with the build over the water's surface where
    // the scene has water drawn.
    ...(froxels ? [marking.froxelBuild(), marking.froxelArgs(), marking.froxelMark()] : []),
    ...(froxels && marksWater(rt, viewMarks) ? [marking.froxelBuild(true)] : []),
  ]
  const stages: (PreparedPipeline<unknown> | undefined)[] = [
    ...pipes.map((pipe) => pipe?.prepared),
    // The diff of the instances' boxes feeds the stale: no shadow is planned without it.
    ...castDiffStages(device),
    ...pagedShadowRenderTiersDrawn({ twoSided: true, voxels }).map((tier) => raster.tiers[tier]),
  ]
  return stages.filter((stage) => stage !== undefined)
}

/** The one pass's mask format the projection's pipelines write (`onePassMaskFormat`). */
type MaskFormat = ReturnType<typeof onePassMaskFormat>

/** What a layout's pipelines were last found compiled for (`framePipelinesCompiled`); `tiers` the
 *  families the frame draws, whose `twoSided` follows the table (the pipelines of both stand);
 *  `maskFormat` the one pass's mask the projection's pipelines write (`onePassMaskFormat`). */
interface CompiledFor {
  tiers: CompiledTiers
  rasters: unknown
  translucent: boolean
  froxels: boolean
  water: boolean
  counters: boolean
  maskFormat: MaskFormat
}
const compiledFor = new WeakMap<PagedShadowLayout, CompiledFor>()

/** The families of the raster the frame draws, every pipeline of its passes over `layout` compiled
 *  (the two-sided tiers' always, the voxel tiers' where the session holds voxel bricks) and the
 *  pipelines the frame binds after the plan (`setStages`: the projection's, a classic set's atlas),
 *  or none while one compiles, the missing ones swapped in at once (`compiledOrSwapped`): the
 *  marking, the page management, the raster and the stale write what the next read and advance the
 *  cache, so the frame plans nothing while one compiles. The suns' disks are none of them: a frame draws the filtered read's
 *  shadow until they land, or where the device refuses them. Before the session's first image the frames
 *  wait for them; after it none is held: a set the settings make again waits for its pipelines
 *  before it replaces the set held (`pagedShadowSetMove.ts`); otherwise — a first set, one the plan grew —
 *  the images go on without the set's shadows, every view drawn, and the landing draws them again
 *  (`programLanded`), the set's frame whole from its first plan. Compiled pipelines stay so: nothing
 *  is looked up again for the same graphs and settings. `shadows` are the settings the frame plans
 *  with (`planMapSettings`: a set held for a move keeps its own, and a mask whose asked format
 *  compiles keeps the format compiled, `followMaskLights`), whose mask format its projection binds. */
export function framePipelinesCompiled(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  layout: PagedShadowLayout,
  shadows: ShadowValues,
): CompiledTiers | undefined {
  const pageLayout = rt.lights.pageLayout
  if (!pageLayout) return undefined
  // Compared in place: a frame whose pipelines stand as found makes no record.
  const twoSided = rt.vis.materialTable.twoSided,
    voxels = voxelsPresent(rt),
    rasters = rt.vis.rasters,
    marking = viewMarking(shadows),
    translucent = tracesTranslucent(rt),
    froxels = marking === 'froxels',
    water = marksWater(rt, marking),
    counters = pagedShadowCountersOn(device),
    maskFormat = onePassMaskFormat(shadows.shadowOnePassProjectionMaxLightsPerPixel)
  const known = compiledFor.get(layout)
  if (
    known &&
    known.rasters === rasters &&
    known.tiers.voxels === voxels &&
    known.translucent === translucent &&
    known.froxels === froxels &&
    known.water === water &&
    known.counters === counters &&
    known.maskFormat === maskFormat
  ) {
    known.tiers.twoSided = twoSided
    return known.tiers
  }
  const stages = layoutStages(rt, device, layout, pageLayout, voxels, marking, maskFormat)
  let ready = true
  for (const stage of stages)
    ready = compiledOrSwapped(device, stage, rt.run.gate, CAUSE.programLanded) && ready
  if (!ready) return undefined
  const made: CompiledFor = {
    tiers: { twoSided, voxels },
    rasters,
    translucent,
    froxels,
    water,
    counters,
    maskFormat,
  }
  compiledFor.set(layout, made)
  return made.tiers
}

/**
 * The lights a pixel's one-pass mask keeps that the frame of the set `pagedShadow` plans with
 * (`MaskLightsHold`, read by `planMapSettings`), followed before the plan reads its settings. A count
 * the session asks of the mask format planned, or of one whose pipelines are all compiled
 * (`maskFormatStages`), is planned at once — before the session's first image too, which waits for
 * them; another format's pipelines are swapped in (`compiledOrSwapped`, their landing told) while the
 * frames plan with the count of the format compiled: the masks keep the format their pipelines write,
 * every light its shadow and every mask its denoise, and the image after the last landing swaps the
 * format and its pipelines together. A set held for a move plans with its own settings, the mask
 * followed once it is swapped. The rays of a kind of light turned on or off are followed alike: planned once
 * what draws them is compiled (`rayStages`), so that no image shows a grain unfiltered nor a penumbra hard.
 */
export function followMaskLights(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  pagedShadow: MaskReader,
) {
  if (setMoveHolding(rt)) return
  const session = pagedShadowMapSettings(rt)
  const asked = session.shadows
  const hold = maskLightsOf(rt.lights, asked)
  const { planned } = hold
  const atOnce = !firstImageShown(device)
  let waits = false
  for (const count of MASK_COUNTS) {
    if (asked[count] === planned[count]) continue
    if (atOnce || countLanded(rt, device, pagedShadow, asked, planned, count)) {
      planned[count] = asked[count]
    } else waits = true
  }
  if (!waits) {
    hold.maps = hold.from = undefined
    return
  }
  // Made once a hold, then rewritten each frame from the session's: a setting changed meanwhile that no pipeline waits for is
  // taken at once, the counts alone kept at those compiled.
  hold.maps ??= { ...session, shadows: { ...asked } }
  Object.assign(hold.maps.shadows, asked, planned)
  hold.from = pagedShadow
}

/** The mask's counts, in the order they are followed: the format before the rays whose filter reads it. */
const MASK_COUNTS = [
  'shadowOnePassProjectionMaxLightsPerPixel',
  'shadowRayCountDirectional',
  'shadowRayCountLocal',
] as const satisfies readonly (keyof MaskCounts)[]

/** Whether the pipelines of the count `asked` names are compiled, where they are not those of the one `planned`; swapped in
 *  while they are not (`compiledOrSwapped`). */
function countLanded(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  pagedShadow: MaskReader,
  asked: ShadowValues,
  planned: MaskCounts,
  count: keyof MaskCounts,
) {
  if (count === 'shadowOnePassProjectionMaxLightsPerPixel') {
    const format = onePassMaskFormat(asked[count])
    return (
      format === onePassMaskFormat(planned[count]) ||
      maskFormatLanded(rt, device, pagedShadow, asked, format)
    )
  }
  if (!asked[count] === !planned[count]) return true
  const format = onePassMaskFormat(planned.shadowOnePassProjectionMaxLightsPerPixel)
  return stagesLanded(
    rt,
    device,
    rayStages(rt, device, pagedShadow.res.layout, asked, format, count),
  )
}

/** The pipelines that draw a kind of light at the rays `count` of `shadows`: the filter of its masks where it traces some; the
 *  disks of a sun of none, and the kernels that list their tiles. */
function rayStages(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  layout: PagedShadowLayout,
  shadows: ShadowValues,
  format: MaskFormat,
  count: 'shadowRayCountDirectional' | 'shadowRayCountLocal',
) {
  const passes = { suns: 0, locals: 0 }
  writeDenoiseIterations(shadows, passes)
  if (count === 'shadowRayCountLocal')
    return passes.locals
      ? [...denoiseStages(device, 'light'), ...denoiseStages(device, format)]
      : []
  if (passes.suns) return denoiseStages(device, 'sun')
  return diskStages(rt, device, layout)
}

/** Whether each of `stages` is compiled, all asked whatever one answers. */
function stagesLanded(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  stages: readonly Parameters<typeof compiledOrSwapped>[1][],
) {
  let ready = true
  for (const stage of stages)
    ready = compiledOrSwapped(device, stage, rt.run.gate, CAUSE.programLanded) && ready
  return ready
}

/** A set as the mask's follow reads it: its layout, and the one pass its last projection named. */
interface MaskReader {
  readonly res: { readonly layout: PagedShadowLayout }
  readonly frameScratch?: { readonly variant: OnePassVariant }
}

/** Whether every pipeline of the mask `format` the image of `pagedShadow` draws with is compiled — the
 *  projection's over its layout (`pagedShadowProjectionStages`) and the others that write or read that mask
 *  (`maskFormatStages`) —; those that are not are swapped in, their landing told (`compiledOrSwapped`). */
function maskFormatLanded(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  pagedShadow: MaskReader,
  shadows: ShadowValues,
  format: MaskFormat,
) {
  const { layout } = pagedShadow.res
  const variant = pagedShadow.frameScratch?.variant
  return stagesLanded(rt, device, [
    ...pagedShadowProjectionStages(device, layout, format, tracesTranslucent(rt)),
    ...maskFormatStages(rt, device, layout, variant, shadows, format),
  ])
}

/** The pipelines beside the projection's over `layout` (`pagedShadowProjectionStages`) that write or read the
 *  one pass's mask of `format` in an image under the session's `shadows`, drawn as the image before:
 *  the one pass the last projection named (`variant`), over the capsules' layers or with the strands'
 *  shadow, which a frame would otherwise turn to the plain one (`projectsOnePass`); the strands' own
 *  pass where the strands cast (`encodePagedShadowHairProjection`); and the denoise of that format where the
 *  local lights' masks are filtered (`maskDenoiseIterations`, `denoiseStages`). */
function maskFormatStages(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  layout: PagedShadowLayout,
  variant: OnePassVariant | undefined,
  shadows: ShadowValues,
  format: MaskFormat,
) {
  const p = pipelinesFor(device, layout)
  return [
    ...(variant && (variant.capsule || variant.hair)
      ? [localsPipeline(p, format, 'gbuffer', variant.capsule, variant.hair).pipeline]
      : []),
    ...(rt.gpu.hair?.visible?.shadow ? [localsPipeline(p, format, 'strands').pipeline] : []),
    ...(maskDenoiseIterations(shadows, 'shadowRayCountLocal', 'shadowDenoiseIterations')
      ? denoiseStages(device, format)
      : []),
  ]
}

/** Every pipeline a frame over `layout` waits for or swaps in (`framePipelinesCompiled`): its passes'
 *  (`framePipelines`, the marking `marking`'s) and those it binds after its plan (`setStages`), its
 *  projection's of `maskFormat`. */
function layoutStages(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  layout: PagedShadowLayout,
  pageLayout: GPUBindGroupLayout,
  voxels: boolean,
  marking: PagedShadowViewMarking,
  maskFormat: MaskFormat,
  rasters?: GraphRasters,
) {
  return [
    ...framePipelines(rt, device, layout, pageLayout, voxels, marking, rasters),
    ...setStages(rt, device, layout, pageLayout, voxels, maskFormat, rasters),
  ]
}

/** The compiles of every pipeline a frame over `layout` waits for (`layoutStages`) and of its suns' disks, each asked off
 *  the frame (`PreparedPipeline.prepare`: no frame waits for it), where one is not compiled; none
 *  where each is, or without the shadow page group. What a set the settings make again waits for
 *  before it replaces the set held (`pagedShadowSetMove.ts`): under the settings it will be planned with
 *  (`planMapSettings`, the session's once no move holds the set), its mask format among them, with
 *  the passes beside the projection that write or read that mask (`maskFormatStages`, the one pass
 *  the set held last named): the set swapped in follows the mask at once (`followMaskLights`), and with
 *  the suns' disks, which no frame waits for (`diskStages`). Over
 *  the session's graph outputs, or `rasters`, a set made aside (`rastersCompiles`). */
export function layoutCompiles(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  layout: PagedShadowLayout,
  rasters?: GraphRasters,
) {
  const pageLayout = rt.lights.pageLayout
  if (!pageLayout) return undefined
  const { shadows } = planMapSettings(rt)
  const maskFormat = onePassMaskFormat(shadows.shadowOnePassProjectionMaxLightsPerPixel)
  const marking = viewMarking(shadows)
  const voxels = voxelsPresent(rt)
  const variant = rt.lights.pagedShadow?.frameScratch?.variant
  return compilesOf([
    ...layoutStages(rt, device, layout, pageLayout, voxels, marking, maskFormat, rasters),
    ...maskFormatStages(rt, device, layout, variant, shadows, maskFormat),
    ...diskStages(rt, device, layout),
  ])
}

/** The compiles of every pipeline a frame of the session's maps waits for over the graph outputs
 *  `rasters`, a set made aside while the session draws over its own
 *  (`../../../../frame/prepare/lateGraphs.ts`): the set swapped in then finds its maps' raster made,
 *  and the frame after the swap plans as the one before (`framePipelinesCompiled`). None where the
 *  session holds no maps, or each is compiled. */
export function rastersCompiles(rt: WebgpuPagesRuntime, device: GPUDevice, rasters: GraphRasters) {
  const layout = rt.lights.pagedShadow?.res.layout
  return layout && layoutCompiles(rt, device, layout, rasters)
}

/** The pipelines a frame over `layout` binds after its plan, swapped in with its passes' at once
 *  (`framePipelinesCompiled`), so that none is asked of the frame that binds it: the projection's
 *  over the image's pixels of the mask's `maskFormat` (`pagedShadowProjectionStages`) and, for classic maps, the atlas's
 *  (`atlasStages`) — its one-sided and two-sided tiers, its layers (the static one where the pages
 *  are kept), its sort over one page of layers, the first frame's atlas. */
function setStages(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  layout: PagedShadowLayout,
  pageLayout: GPUBindGroupLayout,
  voxels: boolean,
  maskFormat: MaskFormat,
  rasters: GraphRasters = rt.vis.rasters,
) {
  const projection = pagedShadowProjectionStages(device, layout, maskFormat, tracesTranslucent(rt))
  if (!layout.classic) return projection
  const layers = layout.cacheEnabled ? 2 : 1
  const tiers = atlasTiers(pagedShadowRenderTiersDrawn({ twoSided: true, voxels }))
  const atlas = { layers, buckets: layers, tiers }
  return [...projection, ...atlasStages(device, layout, pageLayout, rasters, atlas)]
}

/** The shadow views' descent's kernels (`pagedShadowDescentPipes`). */
function descentPipes(device: GPUDevice, layout: PagedShadowLayout) {
  const { levels, ...rest } = pagedShadowDescentPipes(device, layout)
  return [...Object.values(rest), ...levels]
}
