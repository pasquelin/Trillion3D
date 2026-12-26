import { followProbeInputs } from './followProbeInputs.ts'
import { lightTransportEpoch } from '../backend/state/lights.ts'
import { directLightResources } from '../prepare/contractLight.ts'
import { encodePoint } from '../slots/run.ts'
import type { PagedShadowResources } from '../../lighting/shadows/pagedShadow/resources.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { readHizSetting } from '../../../../sdk-core/src/contracts/hizOptions.ts'
import { environmentCurve } from '../../../../sdk-core/src/scene/core/environment.ts'
import { viewSharpness } from './cameraPost.ts'
import {
  readFilmSetting,
  tonemapperSharpness,
} from '../../../../sdk-core/src/contracts/filmOptions.ts'
import { beginPreExposure } from '../../post/exposure/pre.ts'
import { storedLightExposureOf } from '../../post/exposure/frame.ts'
import { DIRECT_AT } from '../../lighting/deferred/view.ts'
import { directParams } from './directTiles.ts'
import { uploadSceneLights } from '../backend/state/lightBuffer.ts'
import { readSimpleLightSetting } from '../../../../sdk-core/src/contracts/simpleLightOptions.ts'
import { followSkinTable } from '../../lighting/direct/skinTableSource.ts'
import { followSubsurfaceProfiles } from '../../lighting/subsurfaceProfile/litRows.ts'
import { ensureBounce, syncBouncePlacements } from '../prepare/bounce.ts'
import { followGlobalLighting } from '../prepare/globalLighting.ts'
import {
  bounceHasLight,
  lampCount,
  lampsShine,
  litByLamps,
  litProbes,
  litView,
} from '../prepare/lit.ts'
import { cutAtFill, shadowsFill } from './imageCut.ts'
import type { QueuedBounce } from '../backend/state/bounce.ts'
import {
  createMarkSurface,
  NO_MARKERS,
  type MarkProbes,
  type PoolMarker,
} from '../../lighting/bounce/pool/marks.ts'
import { releaseDiffuseGrid, restartDiffuseGrid } from '../../lighting/bounce/diffuseGridHold.ts'
import { bounceLitOwed, viewProbesCast } from '../../lighting/bounce/screen/cast.ts'
import { bounceCode } from '../../modules/bounce/engine.ts'
import { releaseTranslucencyCache } from '../../lighting/translucentBounce/cacheHold.ts'
import { holdVolumeMarks, markDrawable, radianceMarker } from '../../blend/radianceMark.ts'
import { marksVolumeVoxels } from '../../blend/radianceMarkSetting.ts'
import { ComputeRun } from '../../gpu/core/lazyComputePass.ts'
import { translucentLightVolumeMarks } from '../../modules/translucentLightVolume/engine.ts'
import { eyeMarker } from '../../lighting/surfaceAtlas/sceneDebug/eyeMarker.ts'
import { shadowsCode } from '../../modules/shadows/engine.ts'
import { shadowlessLights } from '../../lighting/shadows/pagedShadow/frame/pagedShadowUnshadowed.ts'
import { lightGridCull } from '../../lighting/tiles/cullView.ts'
import { drawLights, lightDrawViewOf } from '../../lighting/lightDrawRange.ts'
import { pagedShadowMapSettings } from '../../lighting/shadows/pagedShadow/frame/pagedShadowMapSettings.ts'
import {
  encodeLightPatterns,
  lightPatternResources,
  lightPatternRevision,
} from '../../modules/lightPatterns/engine.ts'
import { encodeLightProfiles } from '../../modules/lightProfiles/engine.ts'
import { encodeRectLightAtlas } from '../../modules/rectLightPictures/engine.ts'
import { encodeDistanceFields } from '../../lighting/distanceField/frame.ts'
import {
  atlasOn,
  demandSurfaceAtlas,
  encodeSurfaceAtlas,
  surfaceHitReads,
} from '../../lighting/surfaceAtlas/frame.ts'
import { surfaceAtlasLightOf } from '../../lighting/surfaceAtlas/light.ts'
import { lightSurfaceAtlas } from '../../lighting/surfaceAtlas/lighting/frame.ts'
import { sceneRaysOf } from '../../lighting/surfaceAtlas/lighting/surfaceLighting.ts'
import { bounceHitShadingFollowOf } from './bounceHitShading.ts'
import { heldSkyLight } from './skyLightHeld.ts'
import { skyLightPending, skyLightReadOf } from './skyLightState.ts'
import { cloudShadowOf } from './encodeCloudShadow.ts'
import { encodeAtmosphere } from './encodeAtmosphere.ts'
import { skyCode } from '../../modules/sky/engine.ts'
import { cloudShadowStandIn } from '../../lighting/atmosphere/cloudShadowStandIn.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { frameRecord } from '../frameRecord.ts'

/**
 * The image's exposure words. Exposure is not a light: it sets conversion of radiance into an image,
 * and cannot light anything the declared lights do not already light. The word is the one the CPU
 * knows, read once for the image (`PreExposure.exposure`), in the units of the light the lighting
 * traces. The image's pre-exposure is fixed here (`beginPreExposure`), before any pass writes
 * light: the number every light is written multiplied by, and the scale the composition multiplies
 * the image by until the GPU has measured the image's own (`../../post/exposure/meter.ts`) and
 * copied it over.
 */
function writeExposureWords(rt: WebgpuPagesRuntime, encoder: GPUCommandEncoder) {
  const pre = beginPreExposure(rt, encoder)
  directParams[3] = pre.exposure
  directParams[DIRECT_AT.preExposure] = pre.now
  directParams[DIRECT_AT.shown] = pre.shown
}
/** The tables the lights read, written as they are ready: the skin's and the subsurface profiles' into the light buffer (the toon profiles' are followed where the lit passes' resources are resolved, `litPassResources`). */
function followLitTables(rt: WebgpuPagesRuntime, device: GPUDevice, buffer: GPUBuffer) {
  followSkinTable(rt, device, buffer)
  followSubsurfaceProfiles(rt, device, buffer)
}
/** Camera world position, reused from one image to the next: bounce allocates nothing. */
const viewpoint = new Float64Array(3)
/** The direction an orthographic camera looks along (`orthographic`), which the probes' distance to the camera is measured along. */
const viewForward = new Float64Array(3)
let orthographic = false
/** What the image drew, for the probes' marks, refilled each image. */
const drawn = frameRecord(createMarkSurface())
/** What a runtime keeps for the marks of the cells its lit passes read: the strands' marker and the list of the image's markers, made once. */
interface Marking {
  readonly hair: PoolMarker
  readonly eye: PoolMarker
  readonly list: PoolMarker[]
}
const markings = new WeakMap<WebgpuPagesRuntime, Marking>()

/** The bounce's code where the image works probes: they are its own making (`createGpuBounceProbes`), so it arrived before any
 *  was rigged, and the module runs while the image works them (`WebgpuBounceState.wanted`). */
const probesCode = (rt: WebgpuPagesRuntime) => bounceCode(rt)!

/** The marks of the cells the image's lit passes read: the translucent light volume's (while it marks), the strands' and the eye's (while the scene view reads the probes). */
function markersOf(rt: WebgpuPagesRuntime): readonly PoolMarker[] {
  let held = markings.get(rt)
  if (!held)
    markings.set(rt, (held = { hair: probesCode(rt).hairMarker(rt), eye: eyeMarker(rt), list: [] }))
  // Written in place, cut to its count: emptied by `length = 0`, it gave its store back and the
  // next write made one, at each image.
  const { list } = held
  const volumes = probesCode(rt).translucentBounceMarkers(rt, 'shared')
  let n = 0
  for (; n < volumes.length; n++) list[n] = volumes[n]
  list[n++] = held.hair
  list[n++] = held.eye
  if (list.length !== n) list.length = n
  return list
}

/** The surfaces the image drew — depth, the view's uniform and its size — and the view probes it cast, for the marks of the cells it
 *  reads (`modules/bounce/pool/pool.ts`); with no opaque surface drawn nothing of those, only the translucent surfaces' mark where the image
 *  prepared transparents, which needs no opaque depth; none where there is nothing to mark. */
function drawnSurface(rt: WebgpuPagesRuntime, device: GPUDevice, prepared: boolean) {
  const { gpu, run } = rt
  const opaque = run.depthDrawn && !!gpu.depthView && !!gpu.deferred
  drawn.translucent = radianceMarker(rt, device, prepared)
  if (!opaque && !drawn.translucent) return undefined
  drawn.depth = opaque ? gpu.depthView : undefined
  drawn.view = opaque ? gpu.deferred!.uniform : undefined
  drawn.size[0] = gpu.targetSize[0]
  drawn.size[1] = gpu.targetSize[1]
  drawn.probes = opaque ? probesCode(rt).lastCastProbes(gpu.viewProbes) : undefined
  drawn.markers = opaque ? markersOf(rt) : NO_MARKERS
  return drawn
}

/** The parameters deferred resolve rereads, but for the light count and the grid's tiles, of the
 *  image encoded into `encoder`. */
export function fillDirectParams(
  rt: WebgpuPagesRuntime,
  cam: EngineCamera,
  environment: WebgpuPagesRuntime['lights']['store']['environment'],
  encoder: GPUCommandEncoder,
) {
  directParams.fill(0)
  writeExposureWords(rt, encoder)
  directParams[4] = environmentCurve(environment)
  // The eye itself, under any projection: an orthographic camera's view point is a direction.
  directParams.set(cam.eye, 5)
  directParams[DIRECT_AT.alpha] = readFilmSetting(rt, 'propagateAlpha') ? 1 : 0
  directParams[DIRECT_AT.sharpness] = tonemapperSharpness(
    readFilmSetting(rt, 'tonemapperSharpen'),
    viewSharpness(rt),
  )
}

/** The air of this image, between the light buffer and the surface imprints: the sky's requests, the clouds'
 *  shadow maps, the atmosphere's tables and haze volume, then the sky light's capture over them — the
 *  sky's code's, none while it is absent: no source is set, the air asked nothing of it and the sky
 *  light read as its stand-in. Returns whether the atmosphere was encoded. */
function encodeAir(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  viewProjection: ArrayLike<number>,
  inverseViewProjection: ArrayLike<number>,
) {
  const sky = skyCode()
  sky?.requestSkyAir(rt, device)
  sky?.encodeCloudShadow(rt, device, encoder, cam)
  const air = encodeAtmosphere(rt, device, encoder, cam, viewProjection, inverseViewProjection)
  sky?.encodeSkyCapture(rt, device, encoder)
  return air
}

/** Hands the simple lights the run's settings, at the image's entry: whether the view is lit (`unlit`) and the program's key read their count. */
export function followSimpleLights(rt: WebgpuPagesRuntime) {
  rt.lights.store.simple.configure(
    readSimpleLightSetting(rt, 'allowCheapLights'),
    readSimpleLightSetting(rt, 'hairSimpleLights'),
    readSimpleLightSetting(rt, 'sampledSimpleLights'),
  )
}

/** Turns the lights on or off (`lampsShine`) at the image's entry, before any reader of `lampsOn` — the
 *  light power at the lighting's head, the volumes, the buffer's upload —, so that all of the image see
 *  them as one. Off, the buffer goes up with no light counted and the image counts none; a turn moves
 *  the light's transport (`lightTransportEpoch`) and writes the buffer again whole. */
export function followLamps(rt: WebgpuPagesRuntime) {
  const { lights } = rt
  const shine = lampsShine(rt)
  if (shine === lights.lampsOn) return
  lights.lampsTurns++
  lights.uploadedEpoch = -1
  lights.lampsOn = shine
}

/** A view that lists no light: the scene's lights are followed as far as they exist. The world's
 *  change boxes stay for the first lit frame's plan. */
function followUnlitLights(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const {
    lights,
    lights: { store },
  } = rt
  // A lit view with no lamp may still hold an environment: its irradiance goes to the GPU.
  if (!store.unlit) uploadSceneLights(device, lights)
  if (lights.buffer) followLitTables(rt, device, lights.buffer)
}

/** The compute passes that empty the translucent light volume's marks. */
const volumeMarkRun = new ComputeRun()

/**
 * The cells of the translucent light volume the see-through surfaces will read, prepared to be marked (`translucentLightVolumeMarkVoxels`,
 * `translucentLightVolumeMarks`, lent by the volume's code: none while it is absent): the cascades placed and the marks emptied, before the pass that draws the surfaces marks them with the
 * probe cache's (`drawRadianceMark`), else alone (`drawHeldVolumeMarks`, in the pre-light step). Only where that pass can be drawn this
 * image, else the volume is made whole. After the lights are uploaded, with the transparents prepared (`prepared`).
 */
function prepareVolumeMarks(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  prepared: boolean,
) {
  if (!marksVolumeVoxels(rt) || !prepared || !markDrawable(rt))
    return holdVolumeMarks(rt, device, undefined)
  const marks = translucentLightVolumeMarks(rt, device, volumeMarkRun.begin(encoder), cam)
  volumeMarkRun.end()
  holdVolumeMarks(rt, device, marks)
}

/** The light grid's buffer at this image's size. */
function ensureLightGrid(rt: WebgpuPagesRuntime) {
  const { lights } = rt,
    { tiles } = lights,
    [width, height] = rt.gpu.targetSize
  if (lights.buffer)
    tiles?.ensure(
      width,
      height,
      lights.buffer,
      readHizSetting(rt, 'lightGridMaxCulledLightsPerCell'),
      readHizSetting(rt, 'lightGridLinkedLists'),
    )
}

/**
 * The lights' side of an image up to its per-tile light lists, lit views only: the light patterns' indices are in the kind words
 * before the buffer goes up, the light profiles' slices likewise, the places of the rectangle lights' pictures in their atlas likewise, the paged shadow maps' CPU plan (`../../modules/shadows/pagedShadow/frame/`)
 * gives every shadowed light its projection record before the light buffer goes up, the buffer goes to the GPU before the per-tile lists
 * (the blend pass reads it directly, without tiles, and must stay lit even on a device that could not fit the lists), the lights
 * this view draws are written once into their kind words (the light lists and the walks of every light read the bit), then the
 * lists. Returns whether the lists were encoded.
 */
function encodeLightLists(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  viewProjection: ArrayLike<number>,
) {
  const { lights } = rt,
    { store } = lights
  encodeLightPatterns(rt, device, encoder, cam)
  encodeLightProfiles(rt, device)
  encodeRectLightAtlas(rt, device, encoder)
  // The shadows' plan, none while their code is absent: no light then reads a shadow.
  const shadows = shadowsCode()
  if (shadows) shadows.planPagedShadowFrame(rt, device, cam)
  else shadowlessLights(lights)
  uploadSceneLights(device, lights)
  drawLights(
    device,
    lights.buffer,
    store,
    lights.drawn,
    lightDrawViewOf(cam, store, pagedShadowMapSettings(rt).shadows),
  )
  if (lights.buffer) followLitTables(rt, device, lights.buffer)
  ensureLightGrid(rt)
  return encodeTileLists(rt, device, encoder, viewProjection, cam)
}

/** The pass slots' casters drawn into the pages the shadow maps cleared (`shadowPagesCleared`),
 *  handed the maps' set: one function, so that a frame makes no closure. */
const castIntoClearedPages = (
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  res: PagedShadowResources,
) => void encodePoint(rt, 'shadowPagesCleared', device, encoder, cam, res)

/**
 * The shadow pages of a lit image (`lit`), which its lighting reads; returns the encoder the image goes on in. A plan that fills the
 * shadow maps from nothing — the cache holds no frame of this view's —, read before they are encoded, has them drawn in a part of
 * their own, cut on either side (`imageCut.ts`). Before the maps: the lit image's resources resolved for the passes of the
 * `beforeMarking` point (`../slots/table.ts`), as before they moved, which they read as resolved (`heldDirectLightResources`), then
 * those passes — the sampled lighting's samples, before the maps' pages are marked, where the samples mark them; nothing otherwise.
 */
function encodeShadowPages(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  lit: boolean,
): GPUCommandEncoder {
  const filling = lit && shadowsFill(rt.lights.pagedShadow, rt.views.active.id)
  encoder = cutAtFill(rt, device, encoder, filling)
  if (lit) {
    directLightResources(rt)
    encodePoint(rt, 'beforeMarking', device, encoder, cam)
    shadowsCode()?.encodePagedShadowFrame(rt, device, encoder, cam, castIntoClearedPages)
  }
  return cutAtFill(rt, device, encoder, filling)
}

/**
 * Direct lighting of an image, in order: the paged shadow maps' CPU plan, the light buffer, the per-tile
 * light lists (cut by the depth pyramid this image built), the air (the sky's requests, the clouds' shadow maps,
 * the atmosphere's tables, which read the shadow pages of the image before, and the sky light's capture over them),
 * the surface atlas's capture of the imprints, the paged shadow maps' GPU work (`../../modules/shadows/pagedShadow/frame/pagedShadowEncode.ts`), the surface
 * atlas's lighting, which reads the air, bounce, then
 * the parameters deferred resolve will reread. A scene with no declared light launches neither
 * shadows nor lists: it pays nothing but the probes rigged (`bounceHasLight`), and the unlit view outputs its raw albedo. Returns whether the
 * atmosphere was encoded. `prepared`: the transparents were prepared this image (`prepareBlend`), which the probe cache's mark draws.
 * An image that fills is cut at its fills — after a global field composited whole, before and after shadow maps drawn from nothing
 * (`imageCut.ts`) —: the image goes on in the frame's last part (`imagePart`).
 */
export function encodeDirectLights(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  viewProjection: ArrayLike<number>,
  inverseViewProjection: ArrayLike<number>,
  prepared: boolean,
) {
  const { lights } = rt,
    { store } = lights
  const active = lampCount(rt)
  lights.lightsActive = active
  // The meshes' distance fields and the global field, before any pass that reads them: a field
  // composited whole, a fill, ends the image's part (`imageCut.ts`).
  const whole = encodeDistanceFields(rt, device, encoder, cam, heldSkyLight(rt))
  encoder = cutAtFill(rt, device, encoder, whole)
  // The exposure words of the image, in the part it goes on in (`beginPreExposure`).
  fillDirectParams(rt, cam, store.environment, encoder)
  // The unlit view reads neither light lists nor a shadow map: it therefore encodes none of them.
  // The world's change boxes wait: the first lit frame's invalidation stales its pages.
  // A view that is not lit (`ViewOverrides.lighting`) lists none either.
  const lightable = litView(rt)
  const lit = litByLamps(rt)
  // The per-tile light lists come before the surface atlas's update.
  const listed = lit && encodeLightLists(rt, device, encoder, cam, viewProjection)
  if (!lit) followUnlitLights(rt, device)
  // The air before the imprints and the cache's capture of them:
  // the imprints' rays read the sky's light and the clouds' shade of this image, not the last. Its tables read the shadow pages of the image before.
  const air = encodeAir(rt, device, encoder, cam, viewProjection, inverseViewProjection)
  // The imprints of the meshes captured into their atlas, for the rays that read it (`lighting/surfaceAtlas/frame.ts`).
  encodeSurfaceAtlas(rt, device, encoder, cam)
  // Shadow pages of this image, which the lighting below reads, in a part of their own where they fill.
  encoder = encodeShadowPages(rt, device, encoder, cam, lit)
  // The light of the imprints' texels, which the rays of the bounce and of the reflections read, brought up to date by the lights just pushed.
  lightSurfaceImprints(rt, device, encoder, cam, viewProjection)
  // The probes follow what lights the world now, the sky light's cube and the emissive surfaces.
  if (!lit && !(lightable && bounceHasLight(rt))) {
    // No marks of an image before outlive it.
    holdVolumeMarks(rt, device, undefined)
    return air
  }
  prepareVolumeMarks(rt, device, encoder, cam, prepared)
  encodeBounce(rt, device, encoder, cam, prepared)
  // Kept bounce resources follow the placements even while bounce is toggled off.
  syncBouncePlacements(rt)
  if (listed) postListSizes(rt, active)
  return air
}

/** The lists' size, posted only when they were encoded. */
function postListSizes(rt: WebgpuPagesRuntime, active: number) {
  const { tiles } = rt.lights
  if (!tiles) return
  directParams[0] = active
  directParams[1] = tiles.tilesX
  directParams[2] = tiles.tilesY
  logFirstDirectFrame(rt)
}

/**
 * The surface atlas's lighting for this image (`lighting/surfaceAtlas/lighting/frame.ts`): its direct light from the lights in their
 * buffer, its radiosity from the sky, the clouds' shade and the world field, its final light for every ray after.
 * The image's pre-exposure is the number the lights' rays are held relative to.
 */
function lightSurfaceImprints(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  viewProjection: ArrayLike<number>,
) {
  const lightPattern =
    lightPatternResources(rt, 'lightPatternBounce') ?? rt.gpu.deferred?.placeholders.lightPattern
  if (!lightPattern) return
  lightSurfaceAtlas(rt, device, encoder, {
    cam,
    viewProjection,
    viewPreExposure: directParams[DIRECT_AT.preExposure],
    sky: skyLightReadOf(rt),
    cloudShadow: cloudShadowOf(rt) ?? cloudShadowStandIn(device),
    lightPattern,
  })
}

/** The per-tile light lists of this image, which the demand pass and the resolve read: false when
 *  none could be encoded — no lists, no depth, or a device that could not fit them. */
function encodeTileLists(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  viewProjection: ArrayLike<number>,
  cam: EngineCamera,
) {
  const { lights, gpu } = rt,
    { tiles } = lights,
    [width, height] = gpu.targetSize
  // Sized at the image's start (`ensureLightGrid`); a buffer the lights' growth replaced since is bound
  // again by the pass.
  if (!tiles || !lights.buffer) return false
  tiles.update(viewProjection, cam.eye, width, height, lightGridCull(rt, device, cam))
  return tiles.encode(encoder, rt.run.frame)
}

/** The probes traced again where a light, the light patterns the bounce reads, or the surface atlas their rays read
 *  (`surfaceAtlasOn`, or the light its pages hold: `lightSettled`) changed. */
function restartOnLightChange(
  rt: WebgpuPagesRuntime,
  probes: NonNullable<WebgpuPagesRuntime['bounce']['probes']>,
) {
  const { bounce, lights } = rt
  // The epoch rises as soon as a light is added, set or removed, or the sky light gives another light: that is the signal the
  // grid needs to restart, and it costs no read. A change of fog alone is not one.
  // The light patterns the bounce's lights wear are light transport too: the atlas changed, or the bounce began or
  // stopped reading it (`lightPatternBounce`), and the probes are traced again.
  // The atlas turned on or off gives the rays that meet a surface another light. So does its light reaching its end: a page
  // captured after the probes traced it — an emitter's, as the compiles of a cold start fall — was read black, and a series
  // closed on it would hold that for good, the image then hanging on which of the two came first. A light that changed
  // likewise: the series it opened closes before the pages took it, and their light's end opens one more.
  const functions = lightPatternRevision(rt, 'lightPatternBounce'),
    epoch = lightTransportEpoch(lights) + bounce.skyEpoch,
    atlas = atlasOn(rt),
    settled = rt.surfaceAtlas?.lighting?.lightSettled ?? 0
  if (
    bounce.lightEpoch !== epoch ||
    bounce.lightPatterns !== functions ||
    bounce.surfaceAtlasOn !== atlas ||
    bounce.atlasSettled !== settled
  ) {
    bounce.lightEpoch = epoch
    bounce.lightPatterns = functions
    bounce.surfaceAtlasOn = atlas
    bounce.atlasSettled = settled
    probes.restart()
    probesCode(rt).restartTranslucencyCache(bounce)
    restartDiffuseGrid(bounce)
  }
}

/** What the probe pass reads this image: the surface atlas's hits, the scene's rays and the surface drawn. */
function queuedBounce(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  probes: NonNullable<WebgpuPagesRuntime['bounce']['probes']>,
  prepared: boolean,
): QueuedBounce {
  return {
    reads: surfaceHitReads(
      rt,
      device,
      undefined,
      probes.cache.views?.light ?? surfaceAtlasLightOf(rt, device),
    ),
    rays: sceneRaysOf(rt.surfaceAtlas?.lighting, rt.run.frame),
    surface: drawnSurface(rt, device, prepared),
  }
}

/**
 * An irradiance-probe batch, when there is work. The grid rereads the light buffer that was just
 * pushed, so bounce follows a moving light without one extra image of lag. A scene where nothing
 * changed and whose grid is converged encodes nothing at all: the Bounce stage is then "unmeasured",
 * never zero.
 */
function encodeBounce(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  prepared: boolean,
) {
  const { bounce, lights } = rt
  // A lamp, a sky light or a surface that gives light exists: that is the signal that rigs the bounce, once.
  ensureBounce(rt, device)
  const probes = litProbes(rt)
  bounce.probesUpdated = 0
  bounce.queued = undefined
  bounce.historyLost = false
  // The irradiance diagnostic view outputs raw values: composition skips ACES and sRGB.
  rt.gpu.deferred?.setRawOutput(lights.store.lightingView === 'bounce')
  if (!probes) {
    releaseTranslucencyCache(bounce, device)
    // A session waking for the bounce's code keeps the field's cache its code makes ahead of the image that wakes it, by the rule it is
    // made by (`askGatherAhead`): a session that wakes in a view that will not bounce — a raw one, the host's word off — keeps none.
    if (!(bounce.waking && bounceLitOwed(rt))) releaseDiffuseGrid(bounce, device)
    return
  }
  syncBouncePlacements(rt)
  // The sky light their rays reach is captured this image, before the imprints (`encodeSkyCapture`): the probes wait only while no cube of it is ready.
  if (skyLightPending(rt)) return
  restartOnLightChange(rt, probes)
  followProbeInputs(rt, cam, probes)
  followGlobalLighting(rt, probes)
  // Camera world position, posted by image entry: the levels re-centre on it by cell step. No
  // allocation. What the image draws tells which cells it reads (`drawnSurface`): a pivoting camera
  // marks the cells it turns to.
  viewpoint.set(cam.eye)
  orthographic = cam.viewPoint[3] === 0
  for (let axis = 0; axis < 3; axis++) viewForward[axis] = -cam.viewPoint[axis]
  // The cache and the levels follow it now, before the view probes and the reflections read them, whenever the pass is encoded.
  probes.track(viewpoint, storedLightExposureOf(rt), bounceHitShadingFollowOf(rt))
  // The rays marched through the field read the surface atlas at their hits: it is made for the images to come.
  demandSurfaceAtlas(rt)
  const queued = queuedBounce(rt, device, probes, prepared)
  // An image that casts view probes marks the cells its own probes stand in: the pass waits for their placement, and the probe
  // cache's update that follows it fills every cell they read before they read it (`encodeQueuedBounce`, in the pre-light step).
  if (viewProbesCast(rt)) bounce.queued = queued
  else encodeBouncePass(rt, encoder, queued)
}

/** The image's probe pass, into `encoder`: the cells marked from the probes the image placed (`placed`), else from what `drawnSurface`
 *  named. */
function encodeBouncePass(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  { reads, rays, surface }: QueuedBounce,
  placed?: MarkProbes,
) {
  const { bounce } = rt,
    probes = bounce.probes!
  if (surface && placed) surface.probes = placed
  // The sky the pass's rays reach is the one the image holds when it is encoded, the one its view probes read.
  probes.encode(
    encoder,
    viewpoint,
    skyLightReadOf(rt),
    reads,
    storedLightExposureOf(rt),
    surface,
    rays,
    orthographic ? viewForward : undefined,
    bounceHitShadingFollowOf(rt),
  )
  bounce.probesUpdated = probes.lastProbes
  // The volume's own cache is worked beside the world's, its cells marked against this image's depth as theirs are.
  probesCode(rt).encodeTranslucencyCache(rt, encoder, {
    reads,
    rays,
    viewpoint,
    forward: orthographic ? viewForward : undefined,
  })
  // The diffuse grid's cache, where it gathers the pixels' light: its cells marked from this image's pixels, as the world's are.
  probesCode(rt).encodeDiffuseGrid(rt, encoder, {
    reads,
    rays,
    viewpoint,
    forward: orthographic ? viewForward : undefined,
    surface,
  })
}

/** The probe pass the image waited with (`encodeBounce`), encoded now that its view probes are placed: from the cells of the probes
 *  `placed`, or, where they placed none, of the last image's. Nothing where the image waited with none. */
export function encodeQueuedBounce(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  placed?: MarkProbes,
) {
  const { bounce } = rt,
    { queued } = bounce
  if (!queued) return
  bounce.queued = undefined
  encodeBouncePass(rt, encoder, queued, placed)
}

/** Configuration of the first image lit by the contract, logged once. */
function logFirstDirectFrame(rt: WebgpuPagesRuntime) {
  const { lights, diag } = rt
  if (lights.firstFrameLogged) return
  lights.firstFrameLogged = true
  diag.engineDiagnostic('direct-lighting-frame', 'First image lit by the contract', {
    version: 1,
    tiles: [lights.tiles?.tilesX ?? 0, lights.tiles?.tilesY ?? 0],
    ...directLightingState(rt),
  })
}

/** Direct-lighting state, as the image and tracking diagnostics publish it. */
export function directLightingState(rt: WebgpuPagesRuntime) {
  const { lights } = rt
  return {
    contractLights: lights.lightsActive,
    view: lights.store.lightingView,
    unlit: lights.store.unlit,
    unavailable: lights.shadowReason,
  }
}
