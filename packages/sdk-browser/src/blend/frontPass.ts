import { frontStamp, type FrontOutputs } from '../lighting/reflections/frontLayer.ts'
import { beginFrontTiles } from '../lighting/reflections/frontTiles.ts'
import { compiledOrSwapped } from '../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../diagnostic/why/names.ts'
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import { readHizSetting } from '../../../sdk-core/src/contracts/hizOptions.ts'
import { blendItemsGroup } from './itemsGroup.ts'
import { waterFrontOf, frontRipplesGroup } from '../modules/water/engine.ts'
import { encodeFrontRuns } from './frontRuns.ts'
import { shadowsCode } from '../modules/shadows/engine.ts'
import { lightsFrontLayer } from '../modules/sampledLights/engine.ts'
import {
  projectsFrontSuns,
  tracesTranslucent,
} from '../lighting/shadows/pagedShadow/frame/pagedShadowGates.ts'
import {
  reflectionFrontMeshesTraced,
  tracedTranslucencyTraced,
} from '../lighting/reflections/wanted.ts'
import { frontStageOf } from './frontStage.ts'
import { drawnBlendItems } from './drawnItems.ts'
import { blendFrontLit } from './frontStageWgsl.ts'
import type { BlendedSurface } from './pipelines.ts'
import { translucencyPassBit } from './translucencyPasses.ts'
import { prepareGrantedTranslucency } from '../frame/prepare/translucencyPrograms.ts'
import { translucentLightVolumeAhead } from '../modules/translucentLightVolume/engine.ts'

/** What `frontOutputsOf` read, rewritten by each call: a frame allocates none. */
const frontRead = {
  outputs: 0 as FrontOutputs,
  traced: false,
  normalsOnly: false,
  shaded: false,
  /** The outputs of the other variant compiled ahead (`otherAhead`); −1 where none is. */
  otherOutputs: -1,
}

/**
 * What the front pass of the scene's transparents writes (`FrontOutputs`), read off the scene and the
 * settings, never off the image's runs, into `frontRead` (`traced`: the trace answers the layer): none
 * where the scene holds no transparent of the `items` its pass draws (`drawnBlendItems`: none a class
 * move retired), the view wants no front layer, or no feature reads what it
 * writes (`encodeFrontPass`). The reflecting surface is written only where the trace answers the
 * front layer (`ReflectionSettings.frontLayer`) or the sampled lighting lights it
 * (`sampledLightsFrontLayer`, which also takes its base colour, of every lit model): else the
 * covering depth alone, which the depth pyramid folds in. The traced translucency's denoiser reads
 * the layer's normal and roughness. Where nothing else reads the surface, the projection of the
 * suns' shadow on the layer (`projectsFrontSuns`) reads its normals alone (`normalsOnly`: outputs 1,
 * 8 bytes a pixel, none of the trace's targets).
 */
function frontOutputsOf(rt: WebgpuPagesRuntime, items = drawnBlendItems(rt.blendState)) {
  const { gpu, blendState } = rt
  if (!gpu.reflection?.front.wanted || !rt.vis.blendPipelines || !items) return
  return frontOutputsFor(rt, blendState.frontLit, blendState.frontOutputs)
}

/** What the front pass writes (`frontOutputsOf`) for transparents of which one is lit by the
 *  sampled lighting where `lit`, whose front stage writes `stage` (`frontStageOf`), as the settings
 *  read now — with a water surface counted where layers about to join bring one (`water`); none
 *  where no feature reads it. */
function frontOutputsFor(rt: WebgpuPagesRuntime, lit: boolean, stage: FrontOutputs, water = false) {
  const { frontLayer } = rt.gpu.reflection!.settings(rt.context, waterFrontOf(rt, water))
  const sampledFront = lightsFrontLayer(rt)
  if (
    !frontLayer &&
    !sampledFront &&
    !readHizSetting(rt, 'hizFoldTransparents') &&
    !tracesTranslucent(rt) &&
    !tracedTranslucencyTraced(rt)
  )
    return
  frontRead.traced = frontLayer
  // The suns' shadow projected onto the layer (`projectsFrontSuns`): its band of the traced radiance, and its normals.
  frontRead.shaded = projectsFrontSuns(rt)
  const own = (lit && sampledFront) || frontLayer || tracedTranslucencyTraced(rt)
  // The layer's own outputs; where the translucent layer's sun shadow alone reads its surface, its normals alone (outputs 1): the
  // receiver's and the denoise's, none of the reflecting surface's other targets, no lobes (the projection reads no coat on the layer:
  // its fragments' own trace reads none).
  const outputs = (lit && sampledFront ? 3 : own ? Math.max(stage, 1) : 1) as FrontOutputs
  frontRead.normalsOnly = !own && frontRead.shaded
  frontRead.outputs = own || frontRead.shaded ? outputs : 0
  // The other variant, compiled ahead where the shadow is traced: the shaded one where a sun comes to project, the plain one where
  // it stops. A layer the shadow alone reads has no plain set to fall back on (its pass draws nothing else): its shaded set is
  // compiled ahead whatever the suns; a layer of its own falls back on the other variant while one compiles (`drawnSet`), and
  // compiles it ahead only where a sun of the scene casts (a sun that comes to cast starts it then).
  const ahead = tracesTranslucent(rt) && (!own || rt.lights.store.shadowedSuns > 0)
  frontRead.otherOutputs = !ahead ? -1 : frontRead.shaded ? (own ? outputs : 0) : outputs
  return frontRead
}

/** The other variant of the stage set a pass writing `read` draws with (`frontRead.otherOutputs`): the shaded one while no sun's
 *  shadow is projected onto the layer, the plain one while one is — compiled ahead, so that the image a sun comes to project in, or
 *  stops, finds it made. None where none is compiled ahead. */
const otherAhead = (
  pipelines: NonNullable<WebgpuPagesRuntime['vis']['blendPipelines']>,
  read: typeof frontRead,
  cut = false,
) =>
  read.otherOutputs < 0
    ? undefined
    : pipelines.front(read.otherOutputs as FrontOutputs, cut, !read.shaded)

/** The front stage set a pass writing `read` draws with (`createFrontStages`), the water's cut one with `cut`: the shaded variant
 *  where the suns' shadow is projected onto a layer whose pass writes its surface without lighting it — its lit fragments that do not
 *  reflect write their normal too. */
const frontStageSet = (
  pipelines: NonNullable<WebgpuPagesRuntime['vis']['blendPipelines']>,
  read: typeof frontRead,
  cut = false,
) => pipelines.front(read.outputs, cut, read.shaded)

/** The blended `layers` as the records will read them (`writeBlendRecords`): a sky surface is a
 *  layer of none. */
const drawnLayers = (layers: readonly BlendedSurface[]) =>
  layers.filter((layer) => layer.surface.sky !== true)

/**
 * What the blended `layers` about to join compile that their own surfaces and the settings name,
 * whatever blend programs will draw them: the programs of the translucency targets that hold them
 * (`prepareGrantedTranslucency`), with the temporal steps that read smaller ones, and the
 * translucent light volume's stages where one is lit from it (`translucentLightVolumeAhead`, its
 * code fetched first where it has not come).
 * Started at the join's first step, beside the blend programs built again for them
 * (`prepareBlendGrowth`), and awaited with the stages their first image binds
 * (`prepareJoiningStages`), which find them in flight or made: a slow device compiles them while it
 * compiles those, and the old class is drawn the shorter time. Asynchronous: what refuses them, or
 * throws, rejects it, which the join's awaits hear.
 */
export async function prepareLayerStages(
  rt: WebgpuPagesRuntime,
  layers: readonly BlendedSurface[],
) {
  const drawn = drawnLayers(layers),
    passes = drawn.reduce(
      (set, { surface }) => set | translucencyPassBit(surface.translucencyPass),
      0,
    )
  return Promise.all([
    prepareGrantedTranslucency(rt, passes),
    translucentLightVolumeAhead(rt, drawn),
  ])
}

/**
 * What the first image of the blended `layers` about to join the pass binds that a frame starts only
 * once they joined (`startProgramsAhead`) and that image then asks — the front stages they make the
 * scene's transparents reach (`frontOutputsOf`), the water's cut set too, the depth stage of the
 * translucent object shadows where the programs cast them (`startObjectShadowStage`), the
 * translucent light volume's stages where one is lit from it, and the mark of the shadow pages they read (`layerMarksReady`) —, and the programs of the
 * translucency targets that hold them, which the frame making those targets asks (both started
 * earlier, `prepareLayerStages`), compiled before they join (`layersCompiled`, `growth.ts`) and,
 * for a session's first layers, before their targets are granted: no frame waits, the old class is
 * drawn meanwhile, and the image they join in finds them made. The front layer a water surface
 * among them asks is counted as they join (`waterFrontOf`'s `joining`). The view's front layer
 * itself is made full size before they join (`waitsForFrontDepth`).
 */
export function prepareJoiningStages(rt: WebgpuPagesRuntime, layers: readonly BlendedSurface[]) {
  const pipelines = rt.vis.blendPipelines
  if (!pipelines || !rt.gpu.reflection) return undefined
  const drawn = drawnLayers(layers),
    lit = rt.blendState.frontLit || drawn.some((layer) => blendFrontLit(layer.surface)),
    stage = Math.max(rt.blendState.frontOutputs, frontStageOf(drawn)) as FrontOutputs,
    // A water surface among them asks the front layer from their join on (`waterFrontOf`): the
    // plan holds it only then, and the stage their first image binds is made before it.
    water = drawn.some((layer) => layer.surface.water === true)
  const read = frontOutputsFor(rt, lit, stage, water),
    front = read && frontStageSet(pipelines, read)
  // The other variant compiled ahead (`otherAhead`) is no join's to wait for: `startFrontStages` starts it.
  return Promise.all([
    front?.prepare(),
    read && pipelines.water?.exclusion && frontStageSet(pipelines, read, true).prepare(),
    pipelines.world.objectShadow && pipelines.objectShadow.prepare(),
    prepareLayerStages(rt, layers),
    drawn.length && shadowsCode()?.layerMarksReady(rt),
  ])
}

/** By each frame entry, and by prepare once the first image's programs landed (`startProgramsAhead`): the front stages the scene's transparents reach compiled
 *  ahead (`frontOutputsOf`), the water's cut set too, no frame waiting for them — the image that
 *  first draws a transparent finds them made, whenever one comes into view. Those a class move
 *  retired count: the move back draws them at the next image, which finds the stages of the lights
 *  and settings of now made, as the lit program is (`askBlendReach`). */
export function startFrontStages(rt: WebgpuPagesRuntime) {
  const read = frontOutputsOf(rt, rt.blendState.blendGpu.length),
    pipelines = rt.vis.blendPipelines
  if (!read || !pipelines) return
  frontStageSet(pipelines, read).start()
  otherAhead(pipelines, read)?.start()
  if (!pipelines.water?.exclusion) return
  frontStageSet(pipelines, read, true).start()
  otherAhead(pipelines, read, true)?.start()
}

/** What the front pass of the image writes (`frontOutputsOf`), none where nothing reads it: its depth alone, which only the pyramid's fold
 *  (`hizFoldTransparents`) reads — no sun projects onto the layer in this image. */
function frontOutputsRead(rt: WebgpuPagesRuntime) {
  const read = frontOutputsOf(rt)
  return read && (read.outputs || readHizSetting(rt, 'hizFoldTransparents')) ? read : undefined
}

/**
 * The stage set a pass writing `read` draws with now (the water's cut one with `cut`): its own (`frontStageSet`) where compiled —
 * swapped in where not (`compiledOrSwapped`) —, else, while it compiles, the other variant of the same outputs where that one is: the
 * shaded and the plain sets keep the same fragments and write the same targets, the shaded one the normals of the lit fragments
 * that do not reflect besides, so the image a sun comes to project in, or stops, still draws its front pass — those fragments trace
 * their own shadow meanwhile. None while neither is compiled.
 */
function drawnSet(
  device: GPUDevice,
  pipelines: NonNullable<WebgpuPagesRuntime['vis']['blendPipelines']>,
  read: typeof frontRead,
  gate: WebgpuPagesRuntime['run']['gate'],
  cut = false,
) {
  const own = frontStageSet(pipelines, read, cut)
  if (compiledOrSwapped(device, own, gate, CAUSE.programLanded)) return own
  const other = pipelines.front(read.outputs, cut, !read.shaded)
  return other !== own && other.ready ? other : undefined
}

/**
 * The transparents' front pass (`../lighting/reflections/frontLayer.ts`), the one producer of the nearest
 * transparent depth, after the transparents were prepared (`prepareBlend`) and bound (`bindBlend`), and
 * before the depth pyramid that folds it in and the trace that reads it: the opaque depth copied into the
 * layer's, then every transparent run of the image — the blends and the transmissive layers — drawn
 * through the front stage, on the items group, which names no light (`blendItemsGroup`). It writes
 * the covering depth into the Hi-Z front layer, and, where a transparent of the scene reflects (`blendState.frontOutputs`) and the settings trace the front layer
 * (`reflectionFrontLayer`, on by default: `reflectionOptions.ts`), the reflecting surface
 * too — with its lobes where one carries them —, the store's front cells held from then on
 * (`holdFront`). None without transparents or a depth pyramid, and none unless a feature reads the layer it
 * writes: the front layer's reflections (`reflectionFrontLayer`), the depth pyramid's fold of the transparents
 * (`hizFoldTransparents`), the projection of the suns' shadow on the layer (`shadowTranslucentQuality` 1,
 * `projectsFrontSuns`) or the traced translucency, which casts its rays where the layer covers the opaque depth (`tracedTranslucencyTraced`); a stage still compiling is swapped in (`compiledOrSwapped`): asked before the session's first image, the
 * frames held for it, and started after it, no frame held, no front pass drawn until it lands, its landing drawing the view again.
 * Drawn once an image: before the lights where the samples' marking reads the layer (`drawsFrontBeforeSampledMarking`,
 * `encodeMarkedLayers`), the call after them then draws nothing. A
 * device that holds fewer colour bytes a sample than the lit layer's targets take draws that layer in
 * two render passes, the same image (`encodeFrontRuns`).
 */
export function encodeFrontPass(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
) {
  const { gpu, vis, run, blendState } = rt,
    reflection = gpu.reflection,
    hiz = vis.gpuHiz
  if (!hiz || !gpu.depthTexture || !blendState.runCount) return
  if (reflection?.front.drawn === frontStamp(run.frame)) return
  const read = frontOutputsRead(rt)
  if (!read || !reflection || !vis.blendPipelines) return
  const { outputs, traced, normalsOnly, shaded } = read
  // Started ahead with the scene's transparents (`startFrontStages`); one that still compiles is
  // swapped in (`compiledOrSwapped`): asked, the frames held, before the session's first image, and
  // after it started with no frame held — no front pass until it lands, as while none is wanted —,
  // its landing drawing the view again. A world that comes to want another stage later (the water
  // turned on) never freezes for its compile.
  const set = drawnSet(device, vis.blendPipelines, read, run.gate)
  if (!set) return
  // The water's items are drawn apart where the programs cut its surface inside an exclusion volume: their stage reads the volumes' table.
  const cut = vis.blendPipelines.water?.exclusion === true,
    cutSet = cut ? drawnSet(device, vis.blendPipelines, read, run.gate, true) : undefined
  if (cut && !cutSet) return
  const hizFront = hiz.front(true)
  if (!hizFront) return
  const { front } = reflection
  encoder.copyTextureToTexture({ texture: gpu.depthTexture }, { texture: front.depth }, [
    front.depth.width,
    front.depth.height,
  ])
  const descriptor = front.begin(
    frontStamp(run.frame),
    hizFront,
    outputs,
    gpu,
    !!set.base,
    normalsOnly,
    // The band of the suns' shadow on the layer, which the shadow projection writes after this pass (`projectsFrontSuns`).
    shaded,
    traced && reflectionFrontMeshesTraced(rt, device),
  )
  // The surface written only for the sampled lighting is not one the reflections trace.
  if (!traced) front.reflected = 0
  // Which variant drew the layer: its own, or the other one standing in while its own compiles (`drawnSet`).
  front.drawnShaded = set === frontStageSet(vis.blendPipelines, read) ? shaded : !shaded
  // The tiles the layer lights start empty where the pass that marks them begins.
  const tiles = outputs === 3 ? front.tiles : undefined
  if (tiles) beginFrontTiles(encoder, tiles)
  const group = blendItemsGroup(rt, device)
  encodeFrontRuns(rt, device, encoder, front, descriptor, {
    set,
    cutSet,
    tiles,
    group,
    ripples: vis.blendPipelines.world.ripples ? frontRipplesGroup(rt, device) : undefined,
  })
  if (outputs === 3) front.surfaceFrom(encoder)
}
