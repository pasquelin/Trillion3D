import { wantsContractLighting } from '../../frame/prepare/lit.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { noiseFrame } from '../../frame/render/noiseFrame.ts'
import { frontStamp } from './frontLayer.ts'
import { firstPersonBoundsOf } from './firstPersonBounds.ts'
import type { ScreenReflection } from './gpu.ts'
import { reflectionLightView } from '../rays/view/group.ts'
import { wants } from './wanted.ts'
import { reflectionsCode } from '../../modules/reflections/engine.ts'
import { mirrorRaysOf } from '../surfaceCache/lighting/surfaceLighting.ts'
import { stageReflectionImage } from './image.ts'
import { holdLitImage } from './litImage.ts'
import { cameraSeen, previousCameraOf } from '../../frame/backend/state/previousCamera.ts'
import { DISTANCE_FIELD_UNITS_PER_METRE as CM } from '../../../../sdk-core/src/contracts/distanceFieldAbi.ts'
import { litFieldReach } from '../surfaceCache/frame.ts'
import type { GlobalDistanceFieldSettings } from '../../../../sdk-core/src/contracts/globalDistanceFieldOptions.ts'
import {
  clipmapExtent,
  clipmapResolution,
  numClipmaps,
} from '../../../../sdk-core/src/lighting/globalDistanceField.ts'
import { drawsLit } from '../../visibility/shader/shadeMode.ts'
import { reflects } from '../../frame/backend/state/viewOverrides.ts'
import { waterFrontOf } from '../../modules/water/engine.ts'
import { layersOwnMotion } from '../../blend/layerMotionHeld.ts'
import { preExposureOf } from '../../post/exposure/pre.ts'
import { readHizSetting } from '../../../../sdk-core/src/contracts/hizOptions.ts'
import type { ReflectionSettings } from '../../../../sdk-core/src/contracts/reflectionOptions.ts'
import { taaRenderJitter } from '../../post/taa/frame.ts'

/** The device offset this image's view-projection is shifted by (`jitterViewProjection`): the
 *  render jitter (`taaRenderJitter`) over the target's size, none when the image is drawn steady; the
 *  scratch tuple it fills is the one every image returns. */
const NO_JITTER = [0, 0] as const
const jitter: [number, number] = [0, 0]
function jitterOf(rt: WebgpuPagesRuntime): readonly [number, number] {
  const [x, y] = taaRenderJitter(rt, jitter)
  if (x === 0 && y === 0) return NO_JITTER
  const { targetSize } = rt.gpu
  jitter[0] = (2 * x) / targetSize[0]
  jitter[1] = (2 * y) / targetSize[1]
  return jitter
}

/** The scene trace the lighting made for this image's reflections where they cast their rays through the scene's triangles: none where the settings or the view say otherwise, or the scene has no acceleration structures. */
export function reflectionSceneRays(rt: WebgpuPagesRuntime, settings: ReflectionSettings) {
  return wants(rt, settings) ? mirrorRaysOf(rt.surfaceCache?.lighting, rt.run.frame) : undefined
}

/**
 * @internal The band over a surface in which the global field `field` holds the surface and what stands on it as one, into `band`
 * (`ReflectionView.fieldVoxel`, `fieldSlope`; `reflectionFieldBand`, `../../modules/reflections/trace/meshesWgsl.ts`): the half voxel of the finest clipmap, metres, and the
 * half voxel of the clipmap that holds a point at most per metre of its distance from the eye — a point past a clipmap's half side lies in the
 * next, whose half side reaches `exponent` times as far, its half voxel `1 / resolution` of it. None where the field has no clipmap, or where
 * the scene stage does not march it (`marched` false: the scene's triangles answer, exactly, or nothing does).
 */
export function fieldBandOf(
  field: GlobalDistanceFieldSettings | undefined,
  marched: boolean,
  band: [number, number],
) {
  band[0] = 0
  band[1] = 0
  if (!field || !marched || numClipmaps(field) === 0) return band
  const resolution = clipmapResolution(field)
  band[0] = clipmapExtent(field, 0) / resolution / CM
  band[1] = field.globalDistanceFieldClipmapExponent / resolution
  return band
}

/** The sphere that holds the first-person stand-ins, the scratch every image fills (`firstPersonBoundsOf`). */
const firstPerson = new Float64Array(4)
/** The global field's band over a surface, the scratch every image fills (`fieldBandOf`). */
const fieldBand: [number, number] = [0, 0]

/** Stages the image's reflection view (`stageReflectionImage`), which the trace and the forward
 *  programs read: `traced`, whether the trace runs this image, `sceneRays` the scene trace its rays
 *  are cast through (`reflectionSceneRays`); unchanged, nothing is sent. */
function writeFrame(
  rt: WebgpuPagesRuntime,
  reflection: ScreenReflection,
  settings: ReflectionSettings,
  traced: boolean,
  sceneRays: ReturnType<typeof reflectionSceneRays>,
) {
  const { gpu, run } = rt,
    { frame } = reflection
  frame.size = gpu.targetSize
  frame.depthDrawn = run.depthDrawn
  frame.frameIndex = noiseFrame(rt)
  frame.eye = run.gate.cam.eye
  frame.preExposure = preExposureOf(rt).now
  frame.exposure = preExposureOf(rt).exposure
  frame.firstPerson = firstPersonBoundsOf(rt, firstPerson)
  // The view was cut, or the image the lit image was drawn at is not the one before: nothing of it describes this image, the history starts again.
  const { held } = reflection.lit
  const revision = run.gate.temporalRevision
  frame.historyCut =
    revision !== reflection.revision ||
    (held.valid && !cameraSeen(previousCameraOf(rt), reflection.litFrame))
  reflection.revision = revision
  // The depth the last trace kept is the lit image's, where it is the same image.
  frame.depthKept = held.valid && reflection.depthImage === held.image
  frame.jitter = jitterOf(rt)
  // The engine's own stillness of the image, the velocity stage's, measured this image before the lighting (`imageStill`).
  const velocity = gpu.velocity
  frame.still = !!velocity?.measured && velocity.still
  // Whether something in the image moves by itself (`imageMovers`): none measured, it may.
  frame.movers = !velocity?.measured || velocity.movers
  // Whether a see-through surface moves by itself (`layerMovers`): none measured, one may; and where one does, whether the
  // layers' motion the last image drew tells each pixel's (`layersOwnMotion`).
  frame.layerMovers = !velocity?.measured || velocity.layerMovers
  frame.layersOwn = layersOwnMotion(rt)
  // The transparents' front surface, answered where this very image's pass wrote it (`encodeFrontPass`).
  frame.front = traced && reflection.front.reflected === frontStamp(run.frame)
  // The depth bias the hits of rays through the scene's triangles read the cards with, from the scene trace the lighting made for the image.
  frame.cardDepthBias = mirrorRaysOf(rt.surfaceCache?.lighting, run.frame)?.depthBias
  frame.fieldReach = rt.surfaceCache ? litFieldReach(rt, rt.surfaceCache) / CM : 0
  // The field's band over a surface, which the meshes' fields stage traces a ray through for a hit: where the scene stage marches the field, not
  // where its rays go through the scene's triangles.
  const marched = settings.marchesField && !sceneRays
  frame.fieldBand = fieldBandOf(rt.distanceFields?.settings, marched, fieldBand)
  frame.settings = settings
  frame.hitUnlit = false
  stageReflectionImage(reflection, frame)
  reflection.stagedFrame = run.frame
}

/**
 * The depth pyramid's trace layers — the nearest and, with the planes, the finished depth's farthest —
 * which the readers of the whole depth read: the direct lights' contact rays (`lighting/shadows/vsm/`)
 * and the reflections' trace both walk them with the screen march (`visibility/hiz/gpu/screenMarch.ts`).
 * They are built with the culling layer, in the visibility's last build
 * (`../../visibility/passes/passes.ts`), from the opaque depth: here only the frame words go up. With
 * `hizFoldTransparents` the build is made again here (`GpuHiz.encodeFull`), in one compute pass after this image's
 * front pass wrote the transparents' covering depth into level 0's front layer (`frontLayer.ts`),
 * which it folds in where the pass drew this image — its frame word up.
 * The settings decide what the layers hold: `hizTrace` — the planes' corners and the finished
 * depth's farthest, or the closest depth of each texel's centre — and `hizFoldTransparents` — the
 * transparent surfaces folded into them, or the opaque depth alone (`hizOptions.ts`).
 */
export function encodeDepthPyramid(rt: WebgpuPagesRuntime, encoder: GPUCommandEncoder) {
  const { gpu, vis, run } = rt,
    hiz = vis.gpuHiz,
    reflection = gpu.reflection
  if (!hiz) return
  // An image whose front pass drew none, a scene that lost its last transparent: the word down, so no
  // reader folds the last glass; and down while the setting leaves the transparents out.
  const folds = readHizSetting(rt, 'hizFoldTransparents')
  hiz.front(folds && reflection?.front.drawn === frontStamp(run.frame))
  hiz.planes(readHizSetting(rt, 'hizTrace') === 'planes')
  // The pass is the view's reflection's, made with the surfaces every lit image draws.
  if (!folds || !run.depthDrawn || !reflection) return
  hiz.encodeFull(reflection.depthPass.begin(encoder))
  reflection.depthPass.end()
}

/** The depth pyramid's resources where this image built its finished-depth layers from the opaque
 *  depth alone — after the raster's rest pass; the fog's furthest depth is read from them —, none where the image drew no depth or its transparents' front is folded into
 *  them: a cell behind a pane is not hidden. */
export function opaquePyramidOf(rt: WebgpuPagesRuntime) {
  const { gpu, vis, run } = rt,
    reflection = gpu.reflection
  if (!run.depthDrawn || !reflection || reflection.front.drawn === frontStamp(run.frame)) return
  return vis.gpuHiz?.depth()
}

/** What the trace of an image's reflections needs of the view staged for it (`stageReflections`):
 *  what the trace (`traceFrame.ts`) is handed. */
export interface StagedReflections {
  reflection: ScreenReflection
  stages: NonNullable<WebgpuPagesRuntime['vis']['reflectionPipelines']>
  depth: NonNullable<ReturnType<NonNullable<WebgpuPagesRuntime['vis']['gpuHiz']>['depth']>>
  lightView: NonNullable<ReturnType<typeof reflectionLightView>>
  surfaces: NonNullable<WebgpuPagesRuntime['gpu']['surfaces']>
  settings: ReflectionSettings
  /** The scene trace this image's rays are cast through (`reflectionSceneRays`), read once an
   *  image: none where they are marched through the field. */
  sceneRays: ReturnType<typeof reflectionSceneRays>
}

/**
 * The image's reflection view, staged before the screen probes, which read it (`stageReflections`), and the image's reflections traced after them
 * (`traceReflections`), before its lighting, as the probes' light is what they read: the view uniform, then one compute pass — both
 * surfaces' rays, traced a pixel each, reused and accumulated (`../../modules/reflections/trace/trace.ts`) into the reflection target the
 * resolve reads and the front radiance the forward fragments read, when the image is lit, its field
 * read from the bounce cascades, its hits from the surface cache. What the lighting's view holds of the image — its
 * inverse view-projection, the eye, the exposure, the display curve, the background — the trace
 * reads there (`gpu.deferred.update`, written before the image is submitted). Every lit image traces
 * and accumulates, still or moving: a still view is how the history fills, a moving one how it
 * follows. A view that shows no lit image (`drawsLit`), or that does not `reflecting`, traces none (the view is still staged:
 * the screen probes and the translucency's light read it), and makes no grid for it.
 * Staged here: the view, whether the image traces or not, and what the trace needs where it does (none else).
 */
export function stageReflections(
  rt: WebgpuPagesRuntime,
  reflecting: boolean,
): StagedReflections | undefined {
  const { gpu, vis, lights, run } = rt,
    reflection = gpu.reflection,
    stages = vis.reflectionPipelines,
    hiz = vis.gpuHiz,
    depth = hiz?.depth(),
    lightView = reflectionLightView(rt)
  // This image traces nothing until its trace says so (`census.copy`).
  reflection?.census.idle()
  // The view is staged wherever the depth pyramid it marches stands, whether the trace's kernels are
  // made or not: the screen probes and the translucency's light read it.
  if (!reflection || !hiz || !lightView) {
    // No reflection, no look: the view goes back to the plain light rather than keep the last one written.
    gpu.deferred?.setReflectionLook(1, 1)
    return undefined
  }
  // The target and the closures' sides follow the closures a pixel of the record holds.
  if (gpu.surfaces) gpu.targetBytes += reflection.follow(gpu.surfaces.closures)
  // The kernels follow the format the surface cache's final light is stored in (the traced
  // reflections' code: none while it is absent or its module off).
  reflectionsCode(rt)?.followReflectionLight(rt, reflection.device)
  // What a ray may spend and which stages run, from the session's settings (`settings.ts`): the `'off'` level traces nothing.
  const settings = reflection.settings(rt.context, waterFrontOf(rt))
  // The look of the light a surface reflects, which the lighting's passes read in the view whether this image traces or not.
  gpu.deferred?.setReflectionLook(settings.contrast, settings.specularScale)
  const surfaces = gpu.surfaces,
    deferred = gpu.deferred,
    traced =
      settings.enabled &&
      reflecting &&
      wantsContractLighting(rt) &&
      drawsLit(run.diagnostic) &&
      !!surfaces &&
      !!lights.buffer &&
      !!deferred
  // Every image whose radiance is built is staged, reflecting or not.
  const sceneRays = reflectionSceneRays(rt, settings)
  writeFrame(rt, reflection, settings, traced, sceneRays)
  if (!depth || !traced || !stages) return undefined
  return { reflection, stages, depth, lightView, surfaces, settings, sceneRays }
}

/** Whether the reflections have a lit image to keep: an image they staged (`stageReflections` told its
 *  view of it), wherever the depth pyramid the view marches stands — whether the trace's kernels are
 *  made or not. */
const holdsLit = ({ gpu, vis }: WebgpuPagesRuntime) =>
  !!vis.gpuHiz && !!gpu.hdrTexture && !!gpu.deferred

/** Whether this image's lit colour is kept for the next image's reflections (`holdReflectionImage`),
 *  so that what is composed onto it is what they read. */
export const keepsLitImage = (rt: WebgpuPagesRuntime) =>
  !!rt.gpu.reflection && holdsLit(rt) && reflects(rt.views.active.overrides)

/** The image's lit colour is kept, once every surface drew into it and before the temporal resolve
 *  reads it: what the next image's reflections reproject their hits into, read as it is, the lit
 *  image once the image is encoded (`adoptLitImage`). */
export function holdReflectionImage(rt: WebgpuPagesRuntime) {
  const reflection = rt.gpu.reflection
  if (!reflection || !holdsLit(rt)) return
  const { frame } = reflection
  reflection.litFrame = rt.run.frame
  holdLitImage(
    reflection.lit,
    frame.viewProjection,
    frame.size,
    frame.preExposure,
    frame.jitter,
    frame.image,
  )
}
