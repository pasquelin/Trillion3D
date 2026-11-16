import { encodeGlobalFieldStats } from '../../lighting/distanceField/debug/pageStats.ts'
import { ComputeRun } from '../../gpu/core/lazyComputePass.ts'
import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { clearValueOf } from '../../../../sdk-core/src/world/math/packedColour.ts'
import { directTiles } from './directTiles.ts'
import { encodeDirectLights } from './encodeLights.ts'
import { imagePart, waitsForSlot } from './encoder.ts'
import { encodeShadingFurnace } from '../../lighting/deferred/furnaceFrame.ts'
import { viewUniformCopy } from '../../lighting/deferred/viewCopy.ts'
import { encodeLightShapes } from '../../lighting/lightShape/frame.ts'
import { prepareLocalFog } from './encodeLocalFog.ts'
import { finishVsmFrame } from '../../lighting/shadows/vsm/frame/vsmFrameEnd.ts'
import { composesOffscreen } from '../../diagnostic/experiments/gpuVariant.ts'
import { encodeTaaPass, taaRenderJitter } from '../../post/taa/frame.ts'
import { encodeVelocity } from '../../post/taa/velocityFrame.ts'
import { encodeExposure, exposureSettings } from '../../post/exposure/frame.ts'
import { preExposureOf } from '../../post/exposure/pre.ts'
import { beginFinishScene, encodeFinish, finishedGroup } from '../../post/finish/frame.ts'
import { encodeToneTable } from '../../post/finish/toneFrame.ts'
import { lightingPhase } from '../../lighting/surfaceCache/lighting/phase.ts'
import {
  composedImage,
  encodeEffects,
  encodeLitEffects,
  encodeOverlayEffects,
  encodeResolvedEffects,
} from './encodeEffects.ts'
import { displayBlendablesDrawn, noteToneSource } from './encodeBlendables.ts'
import { encodeSsrInputBlendables, encodeTranslucencyBlendables } from './encodeLocations.ts'
import { clearResponsive } from '../prepare/responsiveTarget.ts'
import { bounceViewOf, directLightResources, readsAsIs } from '../prepare/contractLight.ts'
import { wantsContractLighting } from '../prepare/lit.ts'
import { SHADING } from '../../materials/surface/pixelModel.ts'
import {
  encodeSubsurfaceScattering,
  subsurfaceSwitches,
  subsurfaceTransmittanceDistance,
} from '../../lighting/subsurface/frame.ts'
import { encodeAfterWater, encodeSkyAndClouds } from './encodeClouds.ts'
import { encodeSkyPass } from './encodeSkyPass.ts'
import { encodeLightShaftBloom } from '../../modules/sky/lightShafts/frame.ts'
import { encodePreLight } from './preLight.ts'
import { preparePathTracing } from '../../lighting/pathTracing/frame.ts'
import { encodeSkyLightTraced } from '../../lighting/skyLightTraced/skyLightTracedFrame.ts'
import { encodeTranslucencyVolume } from '../../lighting/translucency/frame.ts'
import { readHeterogeneousVolumeSetting } from '../../../../sdk-core/src/contracts/heterogeneousVolumeOptions.ts'
import { encodeHeterogeneousVolumes } from '../../lighting/heterogeneousVolumes/liveShadingFrame.ts'
import { encodeHairStrands } from '../../hair/frame.ts'
import { encodeHairLighting } from '../../hair/lighting.ts'
import { encodeWebgpuGuides, guidesShown } from './encodeGuides.ts'
import { encodeHairDebug } from '../../hair/debugView.ts'
import { encodeSubsurfaceDebug } from '../../lighting/subsurface/visualize.ts'
import {
  encodeReflectionDebug,
  reflectionDebugDrawn,
} from '../../lighting/reflections/debugView.ts'
import { encodeRectLightAtlasDebug } from '../../lighting/rectLightAtlas/debug.ts'
import { encodeLightProfileDebug } from '../../lighting/lightProfile/debug.ts'
import { encodeShadowCasterBounds } from '../../lighting/shadows/vsm/debug/casterBounds.ts'
import { encodeOitDebug } from '../../blend/oit/oitDebug.ts'
import { encodeClipmapStats } from '../../lighting/shadows/vsm/debug/clipmapStats.ts'
import { encodeLightGridDebug } from '../../lighting/tiles/debug/gridDebug.ts'
import { encodeTranslucencyVolumeDebug } from '../../lighting/translucency/debug.ts'
import { encodeTranslucencyVolumeSpheres } from '../../lighting/translucency/debugSpheres.ts'
import { encodeVolumetricLightmapVisualize } from '../../lighting/volumetricLightmap/visualize.ts'
import { encodeCloudShadowDebug } from './encodeCloudShadowDebug.ts'
import { encodeClusterStats } from '../../lighting/shadows/vsm/debug/clusterStats.ts'
import { encodeClipmapVirtualSpace } from '../../lighting/shadows/vsm/debug/clipmapVirtual.ts'
import { encodeVsmVisualizeView } from '../../lighting/shadows/vsm/debug/visualizeView.ts'
import { encodeSceneDebug } from '../../lighting/surfaceCache/sceneDebug/frame.ts'
import { encodeSampledDebug } from '../../lighting/manyLightsSampled/debug/frame.ts'
import { beginDisplayFilter, endDisplayFilter } from './encodeDisplayFilter.ts'
import {
  bindBlend,
  composeOnto,
  encodeBlend,
  encodeMarkedLayers,
  prepareBlend,
} from './encodeBlend.ts'
import { encodeFrontPass } from '../../blend/frontPass.ts'
import { effectsShown } from '../../post/effects/stagePlan.ts'
import { holdReflectionImage, keepsLitImage } from '../../lighting/reflections/frame.ts'
import { adoptLitImage } from '../../lighting/reflections/litImage.ts'
import { drawLit, litFirstOf } from './litFirst.ts'
import { viewProj } from '../backend/helpers.ts'
import { beginCamera } from '../backend/state/previousCamera.ts'
import { encodeSeeThroughBackground, encodeXray } from '../../visibility/passes/xray.ts'
import { encodeMeshEdges } from '../../visibility/passes/meshEdges.ts'
import { meshEdgesOf } from '../../visibility/passes/binning.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { BOUNCE_LIGHT_VIEW, lightViewCode, showsRaw } from '../../visibility/shader/shadeMode.ts'
import { createFrameDifference } from '../../diagnostic/see/frameDifference.ts'
import { atlasViewReady, drawAtlasView } from '../../lighting/surfaceCache/frame.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import {
  encodeLightPower,
  encodeSampledFront,
  encodeSampledLights,
} from '../../lighting/manyLightsSampled/frame.ts'
import { reflects, type ViewOverrides } from '../backend/state/viewOverrides.ts'
import { encodeViewOverrides, finishUncomposed } from './viewOverrides.ts'
import { encodeDecalEmission, encodeDecals } from '../../decals/decalFrame.ts'
import { composingOnCanvas, placedOver } from '../io/displayRead.ts'
import { frameRecord } from '../frameRecord.ts'

/** The translucency lighting volume's compute pass, after the lit surfaces. */
const volumeRun = new ComputeRun()

const inverseViewProj = new Float64Array(16),
  cameraWorldArray: [number, number, number, number] = [0, 0, 0, 1]
/** The jitter the raster drew the image with (`taaRenderJitter`), refilled each image. */
const drawnJitter: [number, number] = [0, 0]
/** The size of the image composed, the display's and the surfaces', refilled each image
 *  (`ComposeSource`): the session's own sizes until its close puts them back (`frameRecord`). */
const source = frameRecord({
  drawn: [1, 1] as readonly number[],
  shown: [1, 1] as readonly number[],
  surface: [1, 1] as readonly number[],
})

/** The frame-difference view's resources, when this image of the main view shows it
 *  (`followFrameDifference`). */
function differenceOf(rt: WebgpuPagesRuntime, device: GPUDevice) {
  if (rt.run.diagnostic !== 'frame-difference' || rt.views.active !== rt.views.main) return
  return (rt.gpu.frameDifference ??= createFrameDifference(device))
}

/** The image the composition reads, and the size it is composed at (`source`), from the lit image: the
 *  chain's passes on it come first, the depth of field — the temporal pass resolves what they leave, the
 *  HDR target the lighting wrote where there are none —, then the translucency composed onto it, then
 *  the temporal pass, the exposure measured on
 *  the radiance the image holds, the finishing's passes, the chain's, and the group that finishes it — its
 *  local exposure, the chain's glow, the vignette — when it draws any. Returns it with the temporal pass's
 *  image. */
function encodeImageChain(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  responsive: ReturnType<typeof clearResponsive>,
  raw: boolean,
) {
  const { gpu } = rt
  const blurred = encodeLitEffects(rt, device, encoder, cam)
  // The layers the depth of field has not read, onto the blurred image where it made one, and onto the lit
  // image the next image's reflections keep.
  composeOnto(rt, device, encoder, gpu.hdrView!, blurred)
  // A reference's samples: their mean in the lit image's place, which every pass from here on reads (`ViewOverrides.mean`).
  const drawn = blurred ?? gpu.hdrView!
  const lit = rt.views.active.overrides.mean?.add(encoder, drawn) ?? drawn
  const accumulated = encodeTaaPass(rt, device, encoder, cam, lit, responsive)
  // The resolve's image is at the display's size; the lit one, and the chain's over it, at the
  // size drawn, which the composition upscales.
  source.drawn = accumulated ? gpu.displaySize : gpu.targetSize
  source.shown = gpu.displaySize
  // A debug view's as-is pixels are read from the surfaces, at the size drawn.
  source.surface = gpu.targetSize
  // The passes on the resolved image first, the motion blur: the exposure, the finishing and the
  // chain read the image they leave.
  const resolved = encodeResolvedEffects(rt, device, encoder, accumulated, cam, lit)
  // The scene's chain begun on the image, which the exposure's basic method and the finishing both
  // draw from; the exposure the composition multiplies by, measured on the radiance the image holds
  // before the finishing and the chain touch it (or held, a number or the manual method); the
  // finishing's passes, which read it, then the chain's.
  const image = resolved?.color ?? lit
  const exposure = exposureSettings(rt)
  // The half-size image the image's last pass wrote beside the colour — the motion blur's, else the
  // temporal resolve's — is the chain's: no pass draws one over it. An image none wrote it for — the
  // lit one, drawn below the display, or one the temporal pass is off for — has the chain's own.
  const scene = beginFinishScene(rt, device, encoder, image, source.drawn, raw, resolved?.half)
  encodeExposure(rt, device, encoder, scene, image, source.drawn, raw, exposure, preExposureOf(rt))
  const post = encodeFinish(rt, device, encoder, scene, exposure)
  const effects = encodeEffects(rt, device, encoder, resolved, post, source.drawn, lit)
  let composed = effects
  const finish = finishedGroup(rt, post, effects?.glow)
  // The image the passes before the temporal pass made, where nothing else carries it to the composition.
  if (!composed && lit !== gpu.hdrView) composed = composedImage(gpu, lit)
  if (finish) composed = composedImage(gpu, composed?.color ?? lit, composed?.glow, finish)
  return { accumulated, composed }
}

/** Whether the image is composed onto the canvas, not offscreen: a capture, a diagnostic variant,
 *  what is drawn over the composed image — a guide (`guided`), mesh edges (`meshEdgesOf`), a view
 *  of the reflections' state (`reflectionDebugDrawn`) — or a view placed at a canvas rectangle
 *  composes offscreen; an image withheld — till the view has loaded, or while a load blocks on
 *  slow streaming — composes offscreen and is never shown (`../loop/firstImage.ts`). */
const composesOnCanvas = (rt: WebgpuPagesRuntime, guided: boolean) =>
  !rt.capture.capturing &&
  !guided &&
  !meshEdgesOf(rt) &&
  !reflectionDebugDrawn(rt) &&
  !rt.views.active.rect &&
  !rt.run.imageWithheld &&
  !composesOffscreen(rt.context.diagnosticGpuVariant)

/** @internal The swap-chain view the image is composed onto, none when it composes offscreen
 *  (`composesOnCanvas`). */
export const presentationOf = (rt: WebgpuPagesRuntime, guided: boolean) =>
  composesOnCanvas(rt, guided) ? rt.gpu.presenter?.targetView(...rt.gpu.displaySize) : undefined

/** Where the image `composeImage` draws goes, refilled each image (`targetOf`). */
const target = frameRecord({
  /** The canvas's view it is composed onto now: none where it composes offscreen or waits. */
  presentation: undefined as GPUTextureView | undefined,
  /** The debug views drawn onto the canvas in its place: the frame difference, the atlas. */
  difference: undefined as ReturnType<typeof differenceOf>,
  atlas: false,
  /** Whether it waits for its slot, and is composed onto the canvas alone then (`keeps`). */
  slot: false,
  keeps: false,
})

/** Where the image goes: onto the canvas now (`presentationOf`), or — a paced main image
 *  (`./encoder.ts` `waitsForSlot`) — at its slot (`../loop/slot.ts` `presentAtSlot`): composed onto
 *  the canvas then, from what it keeps, where it would be composed onto it now (`keeps`); else
 *  composed into the display colour, which is put on the canvas then. A debug view drawn onto the
 *  canvas in its place — the frame difference, the surface cache's atlas — waits for none. */
function targetOf(rt: WebgpuPagesRuntime, device: GPUDevice, guided: boolean) {
  const onCanvas = composesOnCanvas(rt, guided),
    difference = onCanvas ? differenceOf(rt, device) : undefined,
    atlas = onCanvas && atlasViewReady(rt)
  target.slot = !difference && !atlas && waitsForSlot(rt)
  target.keeps = onCanvas && target.slot
  target.presentation = target.slot ? undefined : presentationOf(rt, guided)
  target.difference = target.presentation && difference
  target.atlas = !!target.presentation && atlas
  return target
}

/** The surfaces lit into the HDR target: the lighting passes bound to the image's resources, its jitter, its
 *  view and its uniforms, then drawn. The view of the lit image is the diagnostic mode's, or — where the host
 *  asks for the irradiance the probes bounced and the frame is lit with the program that reads them — that.
 *  Under a view, where the view keeps a lit image for the next image's stages (`keepsLitImage`), the image is
 *  first lit as beauty lights it, into that lit image, held there (`holdReflectionImage`, `LitImage.written`):
 *  the stages that read it — the reflections', the screen probes', the screen-space tracing — read the lit
 *  surfaces, never the view's term; then the view's term is drawn into the HDR target, which the image goes
 *  on from (`showLightView`). Returns whether the lit image is held so. */
function lightSurfaces(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  clear: ReturnType<typeof clearValueOf>,
  raw: boolean,
  direct: ArrayLike<number>,
  draw = true,
) {
  const { gpu, run } = rt
  const deferred = gpu.deferred!
  const [width, height] = gpu.targetSize
  const resources = directLightResources(rt)
  deferred.bind(
    gpu.surfaces!,
    gpu.depthView!,
    gpu.hdrView!,
    wantsContractLighting(rt),
    resources,
    (error) => rt.diag.diagnosticFailure('direct-lighting-program-failed', error),
  )
  // The jitter the raster drew this image with: the shadow level reads it.
  deferred.setJitter(taaRenderJitter(rt, drawnJitter), lightingPhase(rt))
  // The bounced light's view and the toon choice are one decision (`bounceViewOf`).
  const view = bounceViewOf(rt, resources) ? BOUNCE_LIGHT_VIEW : lightViewCode(run.diagnostic)
  const first = draw
    ? litFirstOf(view, () => (keepsLitImage(rt) ? gpu.reflection!.lit : undefined))
    : undefined
  deferred.setLightView(first ? 0 : view)
  deferred.setModelSwitches(run.shading[SHADING.switches] | subsurfaceSwitches(rt))
  deferred.setSubsurfaceDistance(subsurfaceTransmittanceDistance(rt))
  deferred.update(inverseViewProj, cameraWorldArray, width, height, clear, raw, direct)
  // The sampled lighting's samples and their screen traces, after the reflection view is staged (`encodePreLight`) and before the lit passes.
  const sampledDirect = directLightResources(rt)
  encodeSampledLights(rt, encoder, sampledDirect)
  // The nearest translucent layer, written by the transparents' front pass (`encodeFrontPass`), lit by the same lighting with its own histories.
  encodeSampledFront(rt, encoder, sampledDirect)
  if (draw) {
    // The size of the lit image's target, which the toon data's targets share (`ContractKey.toonData`).
    const { width: targetWidth, height: targetHeight } = gpu.hdrTexture!
    // Beauty into the kept image after every pass of the image that reads the one the image before
    // held (`drawLit`).
    const hold = () => holdReflectionImage(rt)
    const size = [targetWidth, targetHeight]
    run.gpuDrawCalls += drawLit(deferred, encoder, gpu.hdrView!, size, view, first, hold)
  }
  return !!first
}

/** What is drawn over the lit surfaces, in its order: the sky surfaces, the sky, the fog over the whole image, the haze on the
 *  surfaces and the clouds (`air`), a see-through view's background, the transparents (`blendKey`) and the
 *  particles, drawn into the translucency target, the see-through views' edges, the light shafts' bloom; the lit image whole is kept for the next image's reflections.
 *  Returns what the composition goes on from: the responsiveness the transparents wrote and the
 *  display filter's. */
function drawOverLit(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  { overrides, clear, air, blendKey, held }: OverLit,
  volumes?: () => void,
) {
  // The backdrop and the sky surfaces over it, over the lit surfaces and ahead of everything that is laid over the image, on the groups over the lights the lit pass
  // resolved (`lightSurfaces` made its resources after the first binding): they read nothing the sky, the fog and the volumes make.
  encodeSkyPass(rt, device, encoder, cam, inverseViewProj, !!blendKey)
  // The sky where no surface was drawn, the fog over it and the surfaces, the haze on the surfaces and
  // the clouds over them, before the transparents are drawn.
  encodeSkyAndClouds(rt, device, encoder, cam, air)
  // A see-through view's opaque background, which its edges are drawn over
  // (`../../visibility/passes/xray.ts`).
  encodeSeeThroughBackground(rt, encoder, clear)
  const responsive = clearResponsive(rt, device, encoder)
  const filter = beginDisplayFilter(rt, device)
  volumes?.()
  // Bound again with the lit pass's resources (`lightSurfaces`, resolved after the shadows' projection and every
  // pass that makes one); nothing between makes another, so they are held, not resolved again.
  encodeBlend(
    rt,
    device,
    encoder,
    blendKey && bindBlend(rt, device, true),
    overrides.particles ? directTiles() : undefined,
  )
  // What the image held back for the water is laid after it (`encodeBlend`); an image that did not reach that stage lays it here, none is lost.
  encodeAfterWater(rt)
  // The post-process materials over the translucency drawn after the depth of field, before any
  // pass composes it.
  rt.run.gpuDrawCalls += encodeTranslucencyBlendables(rt, device, encoder)
  // An image that shows no effects has no depth of field to wait for, and one the chain does not
  // follow (`overrides.post`) no pass to compose in: its layers are composed at once, under the
  // see-through views' edges, an overlay on the image and its layers
  // (`../../visibility/passes/xray.ts`).
  if (!effectsShown(rt) || !overrides.post) composeOnto(rt, device, encoder, rt.gpu.hdrView!)
  encodeXray(rt, device, encoder)
  // The light shafts' bloom, added onto the lit image the translucency is composed onto, before the
  // temporal pass and the effects read it.
  encodeLightShaftBloom(rt)
  // The lit image whole, before its resolve: the next image's reflections read it — but a view's
  // term, the lit image being held already as beauty lights it (`lightSurfaces`).
  if (reflects(overrides) && !held) holdReflectionImage(rt)
  return { responsive, filter }
}

/** What lies over the composed image: the mesh edges where asked (`encodeMeshEdges`), the guides
 *  where `guided`, then the debug views asked, in the order they lie on it. */
function encodeOverImage(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  guided: boolean,
) {
  encodeMeshEdges(rt, device, encoder)
  if (guided) encodeWebgpuGuides(rt, encoder, cam)
  // The hair strands' debug views, over the image and the guides.
  encodeHairDebug(rt, device, encoder, cam)
  // The sampled lighting's debug views, over the image too.
  encodeSampledDebug(rt, device, encoder, cam)
  encodeSubsurfaceDebug(rt, device, encoder, cam)
  // The reflections' stages and histories, over the image when asked.
  encodeReflectionDebug(rt, device, encoder)
  // The virtual shadow maps' shadow caster boxes, over the image when asked.
  encodeShadowCasterBounds(rt, device, encoder, cam)
  encodeClipmapVirtualSpace(rt, device, encoder)
  encodeVsmVisualizeView(rt, device, encoder, cam)
  encodeClipmapStats(rt, device, encoder, cam)
  // The sorted translucency's figures of the pixel under the cursor, over the image when asked.
  encodeOitDebug(rt, device, encoder, cam)
  encodeClusterStats(rt, device, encoder, cam)
  // The clouds' shadow and sky occlusion maps, over the image when asked.
  encodeCloudShadowDebug(rt, device, encoder, cam)
  // The light grid's cells, over the image when asked.
  encodeLightGridDebug(rt, device, encoder)
  // The translucency lighting volume's boxes and table, over the image when asked.
  encodeTranslucencyVolumeDebug(rt, device, encoder, cam)
  // The global distance field's page statistics, over the image when asked.
  encodeGlobalFieldStats(rt, device, encoder, cam)
  // The rectangle lights' atlas, drawn over the image when asked.
  encodeRectLightAtlasDebug(rt, device, encoder, cam)
  // The light profiles' atlas, drawn over the image when asked.
  encodeLightProfileDebug(rt, device, encoder, cam)
  // The surface cache's tables and boxes, over the image too.
  encodeSceneDebug(rt, device, encoder, cam)
}

/** @internal Whether the display colour is written beside the canvas: where something reads it, a
 *  filter or an overlay drawn over it (`canvas` false: the image is not composed onto the canvas,
 *  now or at its slot), or a view placed on the main view's canvas, which puts its image back from
 *  it (`placedOver`); else the canvas alone, which holds the image (`composed`) for the held frames.
 *  A reader of the display colour composes it again from what is kept (`freshDisplay`). */
export const writesDisplayOf = (
  rt: WebgpuPagesRuntime,
  canvas: boolean,
  filter: ReturnType<typeof beginDisplayFilter>,
) =>
  !canvas ||
  !!filter ||
  !!rt.context.effects?.stage('after-tone-mapping').length ||
  displayBlendablesDrawn(rt) ||
  placedOver(rt.views)

/** The display image composed from the image the chain left (`image`), and what follows it: the display filter,
 *  the chain's passes after tone mapping, the canvas, the guides, the transparents' maps swapped, the lit image
 *  adopted as the view's lit image. Returns whether it is put on the canvas without the frame's
 *  present: composed onto it now, or at its slot. */
function composeImage(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  image: ReturnType<typeof encodeImageChain>,
  asIs: boolean,
  clear: ReturnType<typeof clearValueOf>,
  filter: ReturnType<typeof beginDisplayFilter>,
) {
  const { gpu, run } = rt
  const { accumulated, composed } = image
  const guided = guidesShown(rt)
  // The frame-difference view composes the display image alone, then draws its difference with
  // the image before onto the canvas (`frameDifference.ts`); the views of the surface cache's
  // atlas draw it onto the canvas in place of the image (`lighting/surfaceCache/debug.ts`).
  const { presentation, difference, atlas, slot, keeps } = targetOf(rt, device, guided)
  const shown = difference || atlas ? undefined : presentation
  run.gpuDrawCalls++
  // Where nothing reads the display colour, the canvas alone gets the image, read through the
  // view's own copy of the view uniform: what it was composed from is kept, the view's own, and a
  // held frame or a read composes it again (`freshDisplay`) — a view drawn since, placed on the
  // canvas, a mirror's or a capture's, lights the shared lighting and writes its uniform.
  const own = writesDisplayOf(rt, !!shown || keeps, filter)
    ? undefined
    : viewUniformCopy(gpu, device)
  // The display's state once this image is submitted (`displaySubmitted`); dropped, it is not.
  gpu.composingDisplay = gpu.displayTexture
  // The linear image the materials in the place of the tone mapper read.
  noteToneSource(rt, composed?.color ?? gpu.hdrView!, !!accumulated)
  // Composed onto the canvas alone at its slot, the image is kept for it, composed nothing now.
  const kept =
    keeps && own
      ? gpu.deferred!.keep(encoder, clear, composed, asIs, source, own)
      : gpu.deferred!.compose(encoder, gpu.displayView!, clear, shown, composed, asIs, source, own)
  gpu.composingCanvas = kept && composingOnCanvas(gpu, kept)
  if (filter) endDisplayFilter(rt, filter, encoder, accumulated?.filter, shown)
  // The chain's passes after tone mapping, over the display image whole: an outline's line.
  encodeOverlayEffects(rt, device, encoder, shown)
  // Composition and filter write the canvas what they write the display colour: it holds it once
  // this image is submitted (`presenter.submitted`), never if it is dropped. The difference's
  // canvas holds no display colour: such a view is never held (`holdWebgpuFrame`).
  if (difference && presentation) difference.encode(encoder, gpu.displayTexture!, presentation)
  else if (atlas && presentation) drawAtlasView(rt, device, encoder, presentation, gpu.displaySize)
  else if (presentation)
    gpu.presenter!.composed(gpu.displayTexture!, gpu.displaySize[0], gpu.displaySize[1])
  encodeOverImage(rt, device, encoder, cam, guided)
  // The transparents read this frame's maps: the frame's buffers swap only now.
  finishVsmFrame(rt, encoder)
  // The materials over the lit image the next image's reflections read, once every pass read it.
  run.gpuDrawCalls += encodeSsrInputBlendables(rt, device, encoder)
  // Every pass of the image that reads or writes the HDR target is encoded: the lit image becomes
  // the view's lit image, and the HDR target the next image lights is the other one.
  adoptLitImage(gpu)
  return !!presentation || slot
}

/** The tone table the composition reads the display value from, baked again where a setting or the
 *  scene's display curve changed: first, so that the transparents drawn on display values, which
 *  copy its words (`writeBlendView`, `drawParticles`), show the colours it gives; then the hair
 *  strands' tangents, macro groups and bounds, once the surfaces are drawn and before the shadows'
 *  pages are marked (`encodeDirectLights`). */
function encodeToneAndHair(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
) {
  encodeToneTable(rt, encoder)
  encodeHairStrands(rt, device, encoder, cam)
}

/** The translucency lighting volume, built over the same shadow maps once the surfaces are lit (the
 *  blends lit from it read it), then the diffuse light of the subsurface-profile pixels scattered
 *  over the lit image, before the sky, the fog and the transparents. */
function encodeVolumeAndScattering(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
) {
  encodeTranslucencyVolume(rt, device, volumeRun.begin(encoder), cam)
  volumeRun.end()
  encodeSubsurfaceScattering(rt, encoder, cam)
}

/** What the lights of the image are prepared with, before the surfaces are lit: the tone table and
 *  the hair, the transparents selected and ordered, the lights' power and their direct lights, the
 *  local fog volumes, the transparents bound and their front pass drawn, the heterogeneous volumes'
 *  shadows and the passes before the lighting. Returns the air the direct lights leave, their tiles
 *  and the transparents' key. */
function prepareLighting(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  overrides: ViewOverrides,
) {
  invertMatrix4(inverseViewProj, viewProj)
  encodeToneAndHair(rt, device, encoder, cam)
  // The transparents are selected and ordered first; light lists encode before resolve, its inputs —
  // every lighting resource the blend group names made with them.
  const blendRuns = prepareBlend(rt, encoder, cam)
  // What the sun's page marking reads of the transparents, in the lights (`encodeDirectLights`): the
  // water's depth, and the front layer where no image before left one.
  // The change of each light's power since the image before, measured at the head of the lighting for every sampling that follows.
  encodeLightPower(rt, encoder, cam.eye, preExposureOf(rt))
  encodeMarkedLayers(rt, device, encoder, blendRuns)
  const air = encodeDirectLights(rt, device, encoder, cam, viewProj, inverseViewProj, blendRuns)
  // An image cut at its fills goes on in the part its last cut opened (`imageCut.ts`).
  encoder = imagePart(rt, encoder)
  const direct = directTiles()
  // The local fog volumes of the view in the light buffer just pushed, and the buffer of their lists,
  // made before any group binds the fog's resources.
  prepareLocalFog(rt, device, cam)
  for (let i = 0; i < 4; i++) cameraWorldArray[i] = cam.viewPoint[i]
  // The transparents bound for the image, and their front pass drawn: their nearest depth and the
  // surface the trace reads.
  const blendKey = blendRuns ? bindBlend(rt, device) : undefined
  if (blendKey) encodeFrontPass(rt, device, encoder)
  // The shadows the heterogeneous volumes cast, built before any light is applied.
  encodeHeterogeneousVolumes(rt, device, encoder, cam, 'shadows')
  encodePreLight(rt, device, encoder, cam, direct, overrides)
  return { air, direct, blendKey }
}

/** What is laid over the lit surfaces reads (`drawOverLit`): the view's overrides, the background,
 *  the air the direct lights leave, the transparents' key, and whether the lit image the next image
 *  reads is held already (`lightSurfaces`). */
type OverLit = {
  overrides: ViewOverrides
  clear: ReturnType<typeof clearValueOf>
  air: boolean
  blendKey: ReturnType<typeof bindBlend> | undefined
  held: boolean
}

/** The transparents drawn over the lit image (`drawOverLit`, `over` what it reads besides) and the
 *  heterogeneous volumes in the order their composition says: what `drawOverLit` returns. */
function drawVolumesAndOverLit(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  over: OverLit,
) {
  // Composited with the translucency (`Translucency` on), the volumes go before the transparents, which are then drawn over them, or after
  // them as `Composition` says; else after (`GetHeterogeneousVolumesComposition`, `HeterogeneousVolumes.cpp:403`).
  const volumesFirst =
    !!readHeterogeneousVolumeSetting(rt, 'heterogeneousVolumesTranslucency') &&
    readHeterogeneousVolumeSetting(rt, 'heterogeneousVolumesComposition') === 0
  const drawn = drawOverLit(
    rt,
    device,
    encoder,
    cam,
    over,
    volumesFirst ? () => encodeHeterogeneousVolumes(rt, device, encoder, cam) : undefined,
  )
  // The heterogeneous volumes, over the lit image once the sky, the fog and the transparents are on it (the default composition: after the translucency).
  if (!volumesFirst) encodeHeterogeneousVolumes(rt, device, encoder, cam)
  return drawn
}

/** Lights the surfaces into the HDR target, draws the forward transparents over it, and composes the
 *  display image at its size; returns whether it landed on the presented swap-chain view. An image
 *  cut at its fills ends in the part its last cut opened, which the caller submits (`imagePart`,
 *  `imageCut.ts`). */
export function encodeSurfaceLighting(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
) {
  const { gpu, run } = rt,
    clear = clearValueOf(run.clearColor)
  if (!gpu.surfaces || !gpu.deferred || !gpu.hdrView || !gpu.depthView || !gpu.displayView)
    throw new Error('DEFERRED_UNAVAILABLE')
  // The camera of the image before, kept once for the histories that reproject by it (`beginCamera`).
  beginCamera(rt, cam)
  // The decals laid over the surfaces the resolve wrote, before any pass reads them
  // (`decalFrame.ts`).
  run.gpuDrawCalls += encodeDecals(rt, device, encoder, cam)
  const overrides = encodeViewOverrides(rt, device, encoder, gpu.surfaces)
  // The lightmap's samples as unlit surfaces, before the motion, the classification and the lighting see the surfaces (`volumetricLightmapVisualize`).
  encodeVolumetricLightmapVisualize(rt, device, encoder, cam)
  // The motion of every texel, once, before any pass reads it: the indirect light, the temporal pass
  // and the motion blur (`../../post/taa/velocityFrame.ts`).
  encodeVelocity(rt, device, encoder, cam)
  // A view the resolve paints, and a lit view that measures, are shown in raw values; a view of
  // the lit image otherwise goes through the display chain as the lit image does (`showsRaw`).
  const raw = showsRaw(run.diagnostic)
  const { air, direct, blendKey } = prepareLighting(rt, device, encoder, cam, overrides)
  // The part the lighting goes on in: the last an image was cut into at its fills (`imageCut.ts`).
  encoder = imagePart(rt, encoder)
  // A path-traced view draws its own lit image: the lighting is set up all the same, and drawn first only where the tracer draws beside it (the wiper).
  const traced = preparePathTracing(rt, device, encoder, cam)
  const held = lightSurfaces(rt, encoder, clear, raw, direct, !traced || traced.wiper)
  // The decals' emissions, added to the lit surfaces.
  run.gpuDrawCalls += encodeDecalEmission(rt, device, encoder)
  if (traced && gpu.depthView) traced.draw(gpu.hdrView, gpu.depthView)
  // The sky lit by rays, added to the lit image once the lights are on it (the reference composites it after the subsurface pass); the indirect pass cut the sky's diffuse for it.
  encodeSkyLightTraced(rt, device, encoder, cam)
  // The hair strands are lit with the lights; they are laid on the image where `hairStrandsComposition` says (`encodeBlend`).
  encodeHairLighting(rt, device, encoder, cam)
  encodeVolumeAndScattering(rt, device, encoder, cam)
  const over = { overrides, clear, air, blendKey, held }
  const { responsive, filter } = drawVolumesAndOverLit(rt, device, encoder, cam, over)
  // The translucency volume's spheres, over the lit image once the transparents, the volumes and the clouds are on it, just before the resolve (`translucencyVolumeVisualize`).
  encodeTranslucencyVolumeSpheres(rt, device, encoder, cam)
  // The light shapes are laid over the lit image once the scene is on it, and the shading furnace test replaces it after them.
  encodeLightShapes(rt, device, encoder, cam)
  encodeShadingFurnace(rt, encoder)
  if (!overrides.post) return finishUncomposed(rt, encoder, overrides, filter)
  // Composition reads the temporal result, or the lit image without accumulation.
  const asIs = readsAsIs(rt)
  const image = encodeImageChain(rt, device, encoder, cam, responsive, raw)
  return composeImage(rt, device, encoder, cam, image, asIs, clear, filter)
}
