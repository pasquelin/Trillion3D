import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { clearValueOf } from '../../../../sdk-core/src/world/math/packedColour.ts'
import { directTiles } from './directTiles.ts'
import { encodeDirectLights } from './encodeLights.ts'
import { imagePart, waitsForSlot } from './encoder.ts'
import { composedImageNumber } from '../loop/imageNumber.ts'
import { encodeShadingFurnace } from '../../lighting/deferred/furnaceFrame.ts'
import { viewUniformCopy } from '../../lighting/deferred/viewCopy.ts'
import { encodeLightShapes } from '../../lighting/lightShape/frame.ts'
import { shadowsCode } from '../../modules/shadows/engine.ts'
import { composesOffscreen } from '../../diagnostic/experiments/gpuVariant.ts'
import { encodeTaaPass, taaDrawnJitter } from '../../post/taa/frame.ts'
import { encodeVelocity } from '../../post/taa/velocityFrame.ts'
import { encodeExposure, exposureSettings } from '../../post/exposure/frame.ts'
import { preExposureOf } from '../../post/exposure/pre.ts'
import { beginFinishScene, encodeFinish, finishedGroup } from '../../post/finish/frame.ts'
import { encodeToneTable } from '../../post/finish/toneFrame.ts'
import { lightingPhase } from '../../lighting/surfaceAtlas/lighting/phase.ts'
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
import {
  bounceViewOf,
  directLightResources,
  imageSampledCuts,
  readsAsIs,
} from '../prepare/contractLight.ts'
import { wantsContractLighting } from '../prepare/lit.ts'
import { SHADING } from '../../materials/surface/pixelModel.ts'
import {
  followSubsurfaceSettings,
  subsurfaceTransmittanceDistance,
} from '../../lighting/subsurfaceProfile/viewProfiles.ts'
import { encodeAfterWater, encodeSkyAndClouds } from './encodeClouds.ts'
import { encodeSkyPass } from './encodeSkyPass.ts'
import { encodeLightShaftBloom } from '../../lighting/lightShafts/frame.ts'
import { encodePreLight } from './preLight.ts'
import { encodePoint, slotSwitches, slotsReplaceLighting } from '../slots/run.ts'
import { skyCode } from '../../modules/sky/engine.ts'
import { encodeWebgpuGuides, guidesShown } from './encodeGuides.ts'
import { encodeBakedLightVolumeVisualize } from '../../modules/bakedLight/samples/engine.ts'
import { viewProbeStoreOf } from '../../lighting/bounce/screen/storeOf.ts'
import { beginDisplayFilter, endDisplayFilter } from './encodeDisplayFilter.ts'
import { bindBlend, encodeBlend, prepareBlend } from './encodeBlend.ts'
import { composeOnto, encodeMarkedLayers } from './composeLayers.ts'
import { encodeFrontPass } from '../../blend/frontPass.ts'
import { effectsShown } from '../../modules/effects/engine.ts'
import {
  holdReflectionImage,
  keepsLitImage,
  reflectionDebugDrawn,
} from '../../lighting/reflections/frame.ts'
import { adoptLitImage } from '../../lighting/reflections/litImage.ts'
import { drawLit, litFirstOf } from './litFirst.ts'
import { viewProj } from '../backend/helpers.ts'
import { beginCamera } from '../backend/state/previousCamera.ts'
import { encodeSeeThroughBackground, encodeXray } from '../../visibility/passes/xray.ts'
import { encodeMeshEdges } from '../../visibility/passes/meshEdges.ts'
import { meshEdgesOf } from '../../visibility/passes/binning.ts'
import { encodeOwedTraceLayers } from '../../visibility/passes/passes.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { BOUNCE_LIGHT_VIEW, lightViewCode, showsRaw } from '../../visibility/shader/shadeMode.ts'
import { createFrameDifference } from '../../diagnostic/see/frameDifference.ts'
import { atlasViewReady, drawAtlasView } from '../../lighting/surfaceAtlas/frame.ts'
import { displayViewsWanted } from '../../modules/instruments/engine.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { reflects, type ViewOverrides } from '../backend/state/viewOverrides.ts'
import { encodeViewOverrides, finishUncomposed } from './viewOverrides.ts'
import { composingOnCanvas, placedOver } from '../io/displayRead.ts'
import { frameRecord } from '../frameRecord.ts'

const inverseViewProj = new Float64Array(16),
  cameraWorldArray: [number, number, number, number] = [0, 0, 0, 1]
/** The jitter the raster drew the image with, refilled each image; handed to the lighting only where it is jittered
 *  (`taaDrawnJitter`). */
const drawnJitter: [number, number] = [0, 0]
/** The size of the image composed, the display's and the surfaces', refilled each image
 *  (`ComposeSource`): the session's own sizes until its close puts them back (`frameRecord`). */
const source = frameRecord({
  drawn: [1, 1] as readonly number[],
  shown: [1, 1] as readonly number[],
  surface: [1, 1] as readonly number[],
})

/** Whether this image of the main view shows the frame-difference view. */
const differenceShown = (rt: WebgpuPagesRuntime) =>
  rt.run.diagnostic === 'frame-difference' && rt.views.active === rt.views.main

/** The frame-difference view's resources, when this image shows it (`followFrameDifference`). */
function differenceOf(rt: WebgpuPagesRuntime, device: GPUDevice) {
  if (!differenceShown(rt)) return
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

/** Whether a debug view of the `debugViews` row draws over the display colour this image (`displayViewsWanted`): the scene seen from
 *  the camera, the probes' and the surface atlas's tables and boxes, the shadow maps' figures… — the reflections' views told apart by
 *  whether their grids are made (`reflectionDebugDrawn`), and none where a view is drawn onto the canvas in the image's place, which
 *  the row's views never lie over: the frame difference (`differenceShown`), the surface atlas's own atlas (`atlasViewReady`). */
const debugViewsOverImage = (rt: WebgpuPagesRuntime) =>
  displayViewsWanted(rt) && !differenceShown(rt) && !atlasViewReady(rt)

/** Whether the image is composed onto the canvas, not offscreen: a capture, a diagnostic variant,
 *  what is drawn over the composed image — a guide (`guided`), mesh edges (`meshEdgesOf`), a view
 *  of the reflections' state (`reflectionDebugDrawn`), a debug view of the `debugViews` row
 *  (`debugViewsOverImage`: composed onto the canvas, its pass wrote a display colour nobody showed —
 *  the scene seen from the camera ran, and the screen kept the composed image) — or a view placed at a canvas rectangle
 *  composes offscreen; an image withheld — till the view has loaded, or while a load blocks on
 *  slow streaming — composes offscreen and is never shown (`../loop/firstImage.ts`). */
const composesOnCanvas = (rt: WebgpuPagesRuntime, guided: boolean) =>
  !rt.capture.capturing &&
  !guided &&
  !meshEdgesOf(rt) &&
  !reflectionDebugDrawn(rt) &&
  !debugViewsOverImage(rt) &&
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
 *  canvas in its place — the frame difference, the surface atlas's atlas — waits for none. */
function targetOf(rt: WebgpuPagesRuntime, device: GPUDevice, guided: boolean) {
  const onCanvas = composesOnCanvas(rt, guided),
    difference = onCanvas ? differenceOf(rt, device) : undefined,
    atlas = onCanvas && atlasViewReady(rt)
  // Asked for every image, the debug views' too: a shown one goes on the canvas with its frame.
  target.slot = waitsForSlot(rt, !difference && !atlas)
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
 *  the stages that read it — the reflections', the view probes', the screen-space tracing — read the lit
 *  surfaces, never the view's term; then the view's term is drawn into the HDR target, which the image goes
 *  on from (`showLightView`). Returns whether the lit image is held so. */
function lightSurfaces(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  clear: ReturnType<typeof clearValueOf>,
  raw: boolean,
  direct: ArrayLike<number>,
  draw = true,
) {
  const { gpu, run } = rt
  const deferred = gpu.deferred!
  const [width, height] = gpu.targetSize
  const resources = directLightResources(rt)
  // The passes of the `litPass` point (`../slots/table.ts`), after the reflection view is staged
  // (`encodePreLight`) and before the lit passes, over the lit image's resources resolved here: the
  // sampled lighting's samples and their screen traces, then the nearest translucent layer the
  // transparents' front pass wrote (`encodeFrontPass`), lit by the same lighting with its own histories.
  // They read the lit image's resources resolved above (`heldDirectLightResources`); the light they
  // leave the local lights' pass is their row's to fill (`PassSlot.fills`): none where their code
  // is absent.
  encodePoint(rt, 'litPass', device, encoder, cam)
  // The program bound after them, its sampled cuts from the light they left this image
  // (`imageSampledCuts`): an image they could not light walks its lights, never adds a black stand-in.
  imageSampledCuts(rt, resources)
  deferred.bind(
    gpu.surfaces!,
    gpu.depthView!,
    gpu.hdrView!,
    wantsContractLighting(rt),
    resources,
    (error) => rt.diag.diagnosticFailure('direct-lighting-program-failed', error),
  )
  // The jitter the raster drew this image with: the shadow level reads it.
  deferred.setJitter(taaDrawnJitter(rt, drawnJitter), lightingPhase(rt))
  // The bounced light's view and the toon choice are one decision (`bounceViewOf`).
  const view = bounceViewOf(rt, resources) ? BOUNCE_LIGHT_VIEW : lightViewCode(run.diagnostic)
  const first = draw
    ? litFirstOf(view, () => (keepsLitImage(rt) ? gpu.reflection!.lit : undefined))
    : undefined
  deferred.setLightView(first ? 0 : view)
  deferred.setModelSwitches(run.shading[SHADING.switches] | slotSwitches(rt))
  deferred.setSubsurfaceDistance(subsurfaceTransmittanceDistance(rt))
  deferred.update(inverseViewProj, cameraWorldArray, width, height, clear, raw, direct)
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
  // The passes of the `underTransparents` point (`../slots/table.ts`): the density volumes
  // composited with the translucency before the transparents, which are then drawn over them.
  encodePoint(rt, 'underTransparents', device, encoder, cam)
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
  // The pass slots' views over the image and the guides: the hair strands' debug views, the sampled
  // lighting's, then the subsurface scattering's.
  encodePoint(rt, 'overImage', device, encoder, cam)
  // The paged shadow maps' views of what the projection drew, over the image when asked: the
  // renderer's own, as a census shape draws one.
  shadowsCode()?.encodePagedShadowVisualizeView(rt, device, encoder, cam)
  // The passes of the `overImageLate` point (`../slots/table.ts`): the debug views over the image
  // whose code is the `debugViews` family's (`../../modules/instruments/debugViewsCode.ts`) — the
  // shadow casters' boxes, the clipmap in virtual space and its statistics, the sorted
  // translucency's figures, the clusters' table, the clouds' maps, the light grid, the
  // translucent light volume's table, the global field's page statistics, the two atlases and the
  // surface atlas's tables and boxes —, each when asked.
  encodePoint(rt, 'overImageLate', device, encoder, cam)
  // The session's store of the view probes' settings made by its first image at the latest, as
  // the surface atlas's debug views made it before they moved, whether or not their code came: the
  // frame's metrics publish it (`bounceState`), the reflections' meshes and the translucency's own
  // cache read it once it stands.
  viewProbeStoreOf(rt)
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
  // the image before onto the canvas (`frameDifference.ts`); the views of the surface atlas's
  // atlas draw it onto the canvas in place of the image (`lighting/surfaceAtlas/debug.ts`).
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
  gpu.composingImage = composedImageNumber(rt)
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
  shadowsCode()?.finishPagedShadowFrame(rt, encoder)
  // The materials over the lit image the next image's reflections read, once every pass read it.
  run.gpuDrawCalls += encodeSsrInputBlendables(rt, device, encoder)
  // Every pass of the image that reads or writes the HDR target is encoded: the lit image becomes
  // the view's lit image, and the HDR target the next image lights is the other one.
  adoptLitImage(gpu)
  return !!presentation || slot
}

/** The tone table the composition reads the display value from, baked again where a setting or the
 *  scene's display curve changed: first, so that the transparents drawn on display values, which
 *  copy its words (`writeBlendView`, `drawParticles`), show the colours it gives; then the passes of
 *  the pass slots' `afterToneTable` point — the hair strands' tangents, macro groups, bounds and
 *  visibility —, once the surfaces are drawn and before the shadows' pages are marked
 *  (`encodeDirectLights`), the stage a pass adds to the view probes' bounce cleared ahead of them
 *  (`rt.bounce.stage`, which the strands arm where they draw). */
function encodeToneAndHair(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
) {
  encodeToneTable(rt, encoder)
  rt.bounce.stage = undefined
  encodePoint(rt, 'afterToneTable', device, encoder, cam)
}

/** What the lights of the image are prepared with, before the surfaces are lit: the tone table and
 *  the hair, the transparents selected and ordered, the lights' power and their direct lights, the
 *  fog spheres, the transparents bound and their front pass drawn, the passes of the
 *  `preLight` point — the density volumes' shadows — and the passes before the lighting. Returns the air the direct lights leave, their tiles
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
  // The passes of the `lightingHead` point (`../slots/table.ts`): the change of each light's power
  // since the image before, measured at the head of the lighting for every sampling that follows.
  encodePoint(rt, 'lightingHead', device, encoder, cam)
  encodeMarkedLayers(rt, device, encoder, blendRuns)
  const air = encodeDirectLights(rt, device, encoder, cam, viewProj, inverseViewProj, blendRuns)
  // An image cut at its fills goes on in the part its last cut opened (`imageCut.ts`).
  encoder = imagePart(rt, encoder)
  const direct = directTiles()
  // The passes of the `lightsPushed` point (`../slots/table.ts`): the fog spheres of the view
  // in the light buffer just pushed, and the buffer of their lists, made before any group binds the
  // fog's resources.
  encodePoint(rt, 'lightsPushed', device, encoder, cam)
  for (let i = 0; i < 4; i++) cameraWorldArray[i] = cam.viewPoint[i]
  // The transparents bound for the image, and their front pass drawn: their nearest depth and the
  // surface the trace reads.
  const blendKey = blendRuns ? bindBlend(rt, device) : undefined
  if (blendKey) encodeFrontPass(rt, device, encoder)
  // The passes of the `preLight` point (`../slots/table.ts`), before any light is applied: the
  // shadows the density volumes cast.
  encodePoint(rt, 'preLight', device, encoder, cam)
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

/** The transparents drawn over the lit image (`drawOverLit`, `over` what it reads besides), then
 *  the passes of the `overTransparents` point (`../slots/table.ts`) over them — the density
 *  volumes in their default composition, after the translucency, then the translucent light volume's
 *  spheres (`translucentLightVolumeVisualize`) just before the resolve: what `drawOverLit` returns. */
function drawOverLitAndAbove(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  over: OverLit,
) {
  const drawn = drawOverLit(rt, device, encoder, cam, over)
  encodePoint(rt, 'overTransparents', device, encoder, cam)
  return drawn
}

/** The surfaces the resolve wrote made ready for the lighting: the camera of the image before
 *  kept, the subsurface settings read, the `writtenSurfaces` point's rows over them, the view's
 *  overrides, the lightmap's samples, and every texel's motion: the view's overrides returned. */
function readySurfaces(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  surfaces: NonNullable<WebgpuPagesRuntime['gpu']['surfaces']>,
) {
  // The camera of the image before, kept once for the histories that reproject by it (`beginCamera`).
  beginCamera(rt, cam)
  // The view's subsurface settings read once for the image, ahead of all that reads them, their code
  // arrived or not: the profiles' rows of the lights, the lit program's switches, the passes.
  followSubsurfaceSettings(rt)
  // The rows standing at the surfaces the resolve wrote, before any pass reads them: the decals laid
  // over them.
  encodePoint(rt, 'writtenSurfaces', device, encoder, cam)
  // The trace layers the visibility passes left to a seal at that point, where it built none.
  encodeOwedTraceLayers(rt, encoder)
  const overrides = encodeViewOverrides(rt, device, encoder, surfaces)
  // The lightmap's samples as unlit surfaces, before the motion, the classification and the lighting see the surfaces (`bakedLightVolumeVisualize`).
  encodeBakedLightVolumeVisualize(rt, device, encoder, cam)
  // The motion of every texel, once, before any pass reads it: the indirect light, the temporal pass
  // and the motion blur (`../../post/taa/velocityFrame.ts`).
  encodeVelocity(rt, device, encoder, cam)
  return overrides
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
  const overrides = readySurfaces(rt, device, encoder, cam, gpu.surfaces)
  // A view the resolve paints, and a lit view that measures, are shown in raw values; a view of
  // the lit image otherwise goes through the display chain as the lit image does (`showsRaw`).
  const raw = showsRaw(run.diagnostic)
  const { air, direct, blendKey } = prepareLighting(rt, device, encoder, cam, overrides)
  // The part the lighting goes on in: the last an image was cut into at its fills (`imageCut.ts`).
  encoder = imagePart(rt, encoder)
  // A row may draw its own lit image (the path tracer's): the lighting is set up all the same, and
  // drawn only where none stands in for it.
  encodePoint(rt, 'litImage', device, encoder, cam)
  const held = lightSurfaces(
    rt,
    device,
    encoder,
    cam,
    clear,
    raw,
    direct,
    !slotsReplaceLighting(rt),
  )
  // The rows' images over the lit surfaces: the decals' emissions added, then the path tracer's,
  // where it stands in for them.
  encodePoint(rt, 'overLitImage', device, encoder, cam)
  // The sky lit by rays, added to the lit image once the lights are on it; the indirect pass cut the sky's diffuse for it.
  // The sky's code's: none while it is absent, as no light is set then.
  skyCode()?.encodeSkyLightTraced(rt, device, encoder, cam)
  // The passes of the `afterSkyTraced` point: the hair strands lit with the lights, laid on the
  // image where `hairStrandsComposition` says (`encodeBlend`).
  encodePoint(rt, 'afterSkyTraced', device, encoder, cam)
  // The passes of the `beforeSky` point, before the sky, the fog and the transparents: the
  // translucent light volume built over the same shadow maps (the blends lit from it read it), first by
  // the table's order, then the subsurface-profile pixels' diffuse light scattered over the image.
  encodePoint(rt, 'beforeSky', device, encoder, cam)
  const over = { overrides, clear, air, blendKey, held }
  const { responsive, filter } = drawOverLitAndAbove(rt, device, encoder, cam, over)
  // The light shapes are laid over the lit image once the scene is on it, and the shading furnace test replaces it after them.
  encodeLightShapes(rt, device, encoder, cam)
  encodeShadingFurnace(rt, encoder)
  if (!overrides.post) return finishUncomposed(rt, encoder, overrides, filter)
  // Composition reads the temporal result, or the lit image without accumulation.
  const asIs = readsAsIs(rt)
  const image = encodeImageChain(rt, device, encoder, cam, responsive, raw)
  return composeImage(rt, device, encoder, cam, image, asIs, clear, filter)
}
