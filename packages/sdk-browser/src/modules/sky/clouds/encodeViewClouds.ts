import { NO_INDEX } from '../../../../../math/src/constants.ts'
import { invertMatrix4 } from '../../../../../math/src/matrix/matrix4Inverse.ts'
import { cloudSeparatesAir, type CloudPart } from '../../../../../sdk-core/src/modules/sky/clouds.ts'
import { cloudMaterialReadsTime } from '../../../../../sdk-core/src/modules/sky/cloudMaterial.ts'
import { cloudShadowOfLight } from '../../../../../sdk-core/src/scene/light/lightCloudShadow.ts'
import { cloudDebugSetup, cloudsInView, cloudSetupOf, type CloudSetup } from './cloudModes.ts'
import { sceneShownFog } from '../../../frame/render/fogSettings.ts'
import { cloudHistoryKey, drawnPartOf } from './drawnPart.ts'
import { advanceCloudView } from './reconstruct.ts'
import { cloudTraceKey, type CloudTraceKey } from './traceExtraLayout.ts'
import { cloudHazeInSecondPass } from './traceOptions.ts'
import type { CloudTraceImage } from './traceLayout.ts'
import type { CloudViewFrame } from './viewGroups.ts'
import { cloudViewProgramsOf } from './viewPrograms.ts'
import { cloudProgramsReady, encodeCloudView } from './viewResolve.ts'
import { cloudDrawnWith, type CloudDrawn } from './viewChoice.ts'
import { createCloudViewGpu, disposeCloudView } from './viewTargets.ts'
import { cloudShadowStandIn } from '../../../lighting/atmosphere/cloudShadowStandIn.ts'
import { skyLightReadOf } from '../../../frame/render/skyLightState.ts'
import { fogHoldout, holdoutOn } from '../../../frame/prepare/alphaHoldout.ts'
import {
  vsmConsumerResources,
  vsmOrStandIns,
} from '../../../lighting/shadows/vsm/frame/vsmConsumers.ts'
import { preExposureOf } from '../../../post/exposure/pre.ts'
import type { EngineCamera } from '../../../camera/engineCamera.ts'
import { litImageShown } from '../../../frame/prepare/contractLight.ts'
import { viewProj } from '../../../frame/backend/helpers.ts'
import { noiseFrame } from '../../../frame/render/noiseFrame.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import {
  airRequests,
  airShapeOfRuntime,
  atmosphereDeclared,
} from '../../../frame/render/airState.ts'
import { writeAirlessFrame } from '../frame/airlessFrame.ts'
import { atmosphereHoldout } from '../../../frame/render/encodeAtmosphere.ts'
import { separateFogTarget } from '../../../frame/render/encodeFogSeparate.ts'
import { cloudShadowOf } from '../../../frame/render/encodeCloudShadow.ts'
import { directTiles } from '../../../frame/render/directTiles.ts'
import {
  followSkyModule,
  skyStateOf,
  sunChannelOf,
  type SkyAirWanted,
} from '../frame/encodeCloudsSky.ts'
import { skyLightAirWanted } from '../skyLight/encodeCapture.ts'
import { cloudTraceFrameOf } from '../frame/skyModuleGate.ts'
import { fogReadOf } from '../../../frame/render/localFogGpu.ts'
import { waterWanted } from '../../water/engine.ts'
import { WORLD_TIME, clockMoves } from '../../../materials/graph/clocks.ts'
import { CAUSE } from '../../../diagnostic/why/names.ts'
import { compiledOrSwapped } from '../../../lighting/deferred/compileLedger.ts'
import { followSkyLanding, skyAwaitsLanding } from '../landing.ts'
import { skyShown } from '../shown.ts'

/**
 * THE CLOUDS IN THE VIEW'S IMAGE, drawn after the sky and the haze on the surfaces and before the
 * transparents (`frame/render/encodeClouds.ts`, `encodeSkyAndClouds`): the scene's depth range, the
 * trace, the haze per pixel where it is asked, the reconstruction from the last image and the
 * composition over the lit image (`./viewResolve.ts`), in the order of the reference's volumetric
 * clouds and their render target. Each view keeps its own images and history
 * (`WebgpuGpuState.clouds`). A view whose sky has no clouds part, that keeps them out of the main
 * view (`inMainView`), whose image shows no lit scene, or whose atmosphere is not drawn yet, draws
 * none, makes none and releases what it made. The clouds stand on the atmosphere's tables where
 * there is one, else on the stand-in air of a scene with none (`cloudAirOf`): the light's own
 * illuminance, no haze.
 */

/** The images after a cut a still camera needs before its clouds hold: the longest cycle of the
 *  four modes (a trace of one pixel in sixteen) and the frames of noise it is read at. */
const SETTLE_IMAGES = 24

const inverse = new Float64Array(16)
const WHITE = [1, 1, 1]

/** What a session given no sky wants of the air: nothing, written again each image. */
const NO_AIR: SkyAirWanted = { separate: false, capture360: false }

/** Whether the air's variant `name` is compiled, read while the sky is not shown: its compile
 *  started where it was not, none asked (`AtmosphereGpu.variant`), its landing drawing the view
 *  again (`compiledOrSwapped`); never without the atmosphere's work. */
function variantCompiled(rt: WebgpuPagesRuntime, name: 'hazeSeparate' | 'capture360') {
  const { atmosphere, device } = rt.gpu
  if (!atmosphere || !device) return false
  return compiledOrSwapped(device, atmosphere.variant(name), rt.run.gate, CAUSE.programLanded)
}

/** The sky module followed (`followSkyModule`), then what the sky light and the clouds ask of the
 *  air: the volumes of the haze apart, where the clouds' haze starts on the cloud past 0 kilometres
 *  (`cloudSeparatesAir`), and the haze around the capture's place. Written each image, ahead of the
 *  encoding of the air. While the sky is not shown (`skyShown`) the air is asked a variant only
 *  once it is compiled, started meanwhile and no frame held on it — the image keeps its air, which
 *  the variants add to and do not change —, so the capture warming reads its volumes as soon as they
 *  are made, and the landing waits for them (`followSkyLanding`). */
export function requestSkyAir(rt: WebgpuPagesRuntime, device: GPUDevice) {
  followSkyModule(rt, device)
  const wanted = skyStateOf(rt)?.air ?? NO_AIR
  skyLightAirWanted(rt, wanted)
  const part = drawnPart(rt)
  if (part && cloudSeparatesAir(part.settings)) wanted.separate = true
  const requests = airRequests(rt),
    shown = skyShown(rt)
  requests.separate = wanted.separate && (shown || variantCompiled(rt, 'hazeSeparate'))
  requests.capture360 = wanted.capture360 && (shown || variantCompiled(rt, 'capture360'))
}

/** The clouds part this view draws, none where the module has none or keeps them out of the view. */
function drawnPart(rt: WebgpuPagesRuntime): CloudPart | undefined {
  const part = skyStateOf(rt)?.sky?.clouds
  if (!part || !cloudsInView(part.settings, false)) return undefined
  return drawnPartOf(part, holdoutOn(rt))
}

/** Whether the clouds of the last image of this view change over time with nothing else moving: they
 *  drift with the wind and a storm flashes by the world's clock (`cloudMaterialReadsTime`) — a
 *  paused world's stands: the clock must have moved since the view's last image (`clockMoves`) —,
 *  and a cut leaves the rebuilding unfinished. A held frame would freeze them. Programs that
 *  compile owe it nothing: their landing draws every view again (`programHearers`). */
export function cloudsMoved(rt: WebgpuPagesRuntime) {
  const view = rt.gpu.clouds
  if (!view?.last.drawn) return false
  const part = drawnPart(rt)
  if (!part) return false
  const timed = cloudMaterialReadsTime(part.material) && clockMoves(rt, WORLD_TIME)
  return timed || view.last.images < SETTLE_IMAGES
}

/** What the clouds of this image stand on: `air`, the atmosphere's tables built this image (`air`
 *  true); `airless`, the stand-in air of a scene with no atmosphere (or one the quality settings turn
 *  off); none where an atmosphere is on and not drawn yet, or the image shows no lit scene. */
function cloudAirOf(rt: WebgpuPagesRuntime, air: boolean) {
  if (air) return 'air' as const
  return atmosphereDeclared(rt) || !litImageShown(rt) ? undefined : ('airless' as const)
}

/** The image's values the trace block is written from. */
function imageOf(
  rt: WebgpuPagesRuntime,
  cam: EngineCamera,
  time: number,
  channel: number,
  airless: boolean,
) {
  const { gpu, lights } = rt
  const first = lights.store.atmosphereLight(0),
    second = lights.store.atmosphereLight(1)
  const tiles = directTiles()
  const image: CloudTraceImage = {
    inverseView: invertMatrix4(inverse, cam.viewProjection),
    view: { width: gpu.targetSize[0], height: gpu.targetSize[1] },
    frameIndex: noiseFrame(rt),
    time,
    airPresent: !airless,
    lightScales: [
      first ? cloudShadowOfLight(first).cloudScatteredLuminanceScale : WHITE,
      second ? cloudShadowOfLight(second).cloudScatteredLuminanceScale : WHITE,
    ],
    viewProjection: viewProj,
    lightGridCells: [tiles[1], tiles[2]],
    sunShadowChannel: channel === NO_INDEX ? undefined : channel,
    preExposure: preExposureOf(rt).now,
    exposure: preExposureOf(rt).exposure,
  }
  return image
}

/** The view's clouds, and the images kept from the last image: made on the first ask. */
function viewOf(rt: WebgpuPagesRuntime, device: GPUDevice) {
  return (rt.gpu.clouds ??= createCloudViewGpu(device))
}

/** Whether this image continues the view's last: not after a cut of the camera, a change of the
 *  allocated size or of the images' kind, nor when the last image drew no cloud or left no
 *  reconstructed image to read; a change of the drawn size alone keeps the history (each image
 *  holds the part of its texture it filled). Counts the images since the cut. */
function continues(rt: WebgpuPagesRuntime, key: string, rebuilds: boolean) {
  const view = rt.gpu.clouds!,
    { last, state } = view
  const revision = rt.run.gate.temporalRevision
  const same = revision === last.revision && key === last.sizes && last.drawn
  last.revision = revision
  last.sizes = key
  const continued = same && (!rebuilds || !!view.reconstructedAt(state.current))
  last.images = continued ? last.images + 1 : 1
  return continued
}

/** Whether the clouds of this image hold anything out of the alpha, where the alpha holdout is in effect: the
 *  clouds themselves (`alphaHole`), or the haze of the air and the fog in front of them, which hold out
 *  (`SceneAtmosphere.holdout`, `SceneHeightFog.holdout`). As the reference does it, for the clouds traced one
 *  pixel to a pixel (the fourth mode) alone, never for a direct trace, and not where the clouds go into the fog's own texture. */
function cloudsHoldOut(rt: WebgpuPagesRuntime, part: CloudPart, setup: CloudSetup) {
  if (!holdoutOn(rt) || setup.direct || setup.mode.index !== 3 || separateFogTarget(rt))
    return false
  const sky = !!rt.gpu.atmosphere && atmosphereHoldout(rt)
  const fog = fogHoldout(rt, sceneShownFog(rt))
  return part.settings.alphaHole || sky || fog
}

/** What the view's cloud programs tell a runtime, made once for it: a compile refused, and the
 *  programs started after the first image landed — every view drawn again with them
 *  (`cloudPrograms`), a still one at the waterline taking the clouds behind the water. */
type ProgramHearers = { failed(error: unknown): void; settled(): void }
const hearers = new WeakMap<WebgpuPagesRuntime, ProgramHearers>()
function programHearers(rt: WebgpuPagesRuntime) {
  let made = hearers.get(rt)
  if (!made) {
    made = {
      failed: (error) => rt.diag.diagnosticFailure('cloud-program-failed', error),
      settled: () => rt.run.gate.resourcesChanged(CAUSE.cloudPrograms),
    }
    hearers.set(rt, made)
  }
  return made
}

/** A record whose fields are written in place. */
type Written<T> = { -readonly [K in keyof T]: T[K] }

/** What this image wants its clouds drawn with: the part, the programs of the air's shape and the
 *  options their key says, given this image's maps, sun's channel and lamps — written into `into`,
 *  a record made for the image where none is given (the view keeps the one it drew with,
 *  `cloudDrawnWith`), the runtime's own where a sky not shown reads it (`cloudsReady`). */
function wantedOf(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  part: CloudPart,
  perspective: boolean,
  airless: boolean,
  into = {} as Written<CloudDrawn>,
): CloudDrawn {
  const { gpu, lights } = rt,
    deferred = gpu.deferred!
  const traced = cloudSetupOf(part.quality, true, perspective)
  const first = lights.store.atmosphereLight(0)
  const channel = sunChannelOf(rt)
  const frame = cloudTraceFrameOf(first, channel !== NO_INDEX, airless)
  const tiles = lights.tiles && directTiles()[0] > 0 ? lights.tiles : undefined
  const key = cloudTraceKey(part.quality, frame, traced, part.material) as Written<CloudTraceKey>
  const setup = key.debugView === 0 ? traced : cloudDebugSetup(traced)
  // A debug view of the tracing holds nothing out of the alpha.
  key.holdout = key.debugView === 0 && cloudsHoldOut(rt, part, setup)
  key.localLights = key.localLights && !!tiles
  const shape = airless ? airShapeOfRuntime(rt) : gpu.atmosphere!.shape
  const { failed, settled } = programHearers(rt)
  into.part = part
  into.programs = cloudViewProgramsOf(device, shape, failed, settled)
  into.setup = setup
  into.key = key
  into.hazed = cloudHazeInSecondPass(part.quality, !airless)
  into.corners = part.quality.cloudEmptySpaceSkippingCorners
  into.maps = vsmOrStandIns(vsmConsumerResources(rt), deferred.placeholders)
  into.channel = channel
  into.tileLights = tiles?.buffer
  return into
}

/** The record a sky not shown reads its clouds' programs through (`cloudsReady`), one a runtime,
 *  written again at each image that reads it. */
const hiddenWanted = new WeakMap<WebgpuPagesRuntime, Written<CloudDrawn>>()
function hiddenWantedOf(rt: WebgpuPagesRuntime) {
  let wanted = hiddenWanted.get(rt)
  if (!wanted) hiddenWanted.set(rt, (wanted = {} as Written<CloudDrawn>))
  return wanted
}

/** What this image draws its clouds with (`wantedOf`): those it wants once they are compiled, or,
 *  while they compile, those the view last drew with (`cloudDrawnWith`); none where neither serves. */
function programsOf(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  part: CloudPart,
  perspective: boolean,
  airless: boolean,
) {
  const wanted = wantedOf(rt, device, part, perspective, airless)
  return cloudDrawnWith(viewOf(rt, device).last, wanted, !!waterWanted(rt))
}

/** Whether the clouds this view would draw are ready, read while the sky is not shown
 *  (`skyShown`): none to draw or none this image can draw, or the material's textures generated, the air built and every
 *  program they want compiled or refused — asked now, off the frame, as an image would (`cloudProgramsReady`).
 *  Nothing is drawn, nor any of the view's images made; what they want is written into the
 *  runtime's own record (`hiddenWantedOf`). Read only by an image that awaits the landing
 *  (`skyAwaitsLanding`). */
function cloudsReady(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  cam: EngineCamera,
  part: CloudPart | undefined,
  stands: ReturnType<typeof cloudAirOf>,
) {
  // None to draw, or none this image can draw — it shows no lit scene, or an atmosphere it does
  // not draw (`cloudAirOf`) —: they hold the landing back no more, and swap in as they land once
  // an image draws them (`cloudDrawnWith`).
  if (!part || !stands) return true
  const { gpu, lights } = rt
  if (!skyStateOf(rt)?.material?.entries || !gpu.deferred || !lights.buffer) return false
  if (stands === 'air' && !gpu.atmosphere?.ready) return false
  const airless = stands === 'airless'
  const w = wantedOf(rt, device, part, cam.perspective !== 0, airless, hiddenWantedOf(rt))
  // A program refused counts as ended: the sky shows without the clouds until its retry lands.
  return cloudProgramsReady(w.programs, w.setup, w.key, w.hazed, w.corners, !!waterWanted(rt), true)
}

/** The air an image of the clouds reads, over `stands` (`cloudAirOf`): the atmosphere's tables and
 *  frame, or the stand-in air of a scene with none, its frame written for this image; none while
 *  the atmosphere's programs are not compiled. */
function airOf(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  cam: EngineCamera,
  part: CloudPart,
  stands: 'air' | 'airless',
) {
  const { atmosphere } = rt.gpu
  if (stands === 'air')
    return atmosphere?.ready
      ? { frame: atmosphere.frameBuffer, ...atmosphere.tables, volumes: atmosphere.volumes }
      : undefined
  return writeAirlessFrame(rt, device, cam, part.settings.planetRadiusKm)
}

/** What the programs `made` read beyond the image, each only where they draw with it. */
function extraOf(
  rt: WebgpuPagesRuntime,
  view: ReturnType<typeof viewOf>,
  made: NonNullable<ReturnType<typeof programsOf>>,
  shade: CloudViewFrame['hazeMaps']['cloudShadow'],
): CloudViewFrame['extra'] {
  return {
    startDistance: made.key.emptySpace ? view.emptySpaceTable.view : undefined,
    maps: made.key.opaqueShadow ? made.maps : undefined,
    tileLights: made.tileLights,
    skyLight: made.key.skyLight ? skyLightReadOf(rt) : undefined,
    cloudShadow: made.key.volumeShadowMap ? shade : undefined,
  }
}

/** What an image of `part` is made from, none where the view cannot draw the clouds yet: the
 *  material's textures not generated, the air's or the lit image's passes not ready, a program not
 *  compiled and none the view drew with that still serves (`programsOf`). The view's history moves
 *  on only for an image that draws. */
function frameOf(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  part: CloudPart,
  stands: 'air' | 'airless',
): CloudViewFrame | undefined {
  const { gpu, lights, run } = rt,
    state = skyStateOf(rt)
  const entries = state?.material?.entries
  const { hdrView, depthView, deferred } = gpu
  if (!entries || !hdrView || !depthView || !deferred || !lights.buffer) return undefined
  if (!run.depthDrawn) return undefined
  const air = airOf(rt, device, cam, part, stands)
  if (!air) return undefined
  const airless = stands === 'airless'
  const made = programsOf(rt, device, part, cam.perspective !== 0, airless)
  if (!made) return undefined
  const view = viewOf(rt, device)
  const allocated = { width: gpu.allocatedSize[0], height: gpu.allocatedSize[1] }
  const size = { width: gpu.targetSize[0], height: gpu.targetSize[1] }
  const cut = !continues(
    rt,
    cloudHistoryKey(allocated, made.key.debugView),
    made.setup.mode.reconstructs,
  )
  // The clouds' shade this image: the maps built, or the stand-in that shades nothing.
  const shade = cloudShadowOf(rt) ?? cloudShadowStandIn(device)
  const separate = separateFogTarget(rt)
  return {
    device,
    encoder,
    programs: made.programs,
    gpu: view,
    part: made.part,
    setup: made.setup,
    key: made.key,
    hazed: made.hazed,
    corners: made.corners,
    plan: advanceCloudView(view.state, allocated, size, cut, made.setup),
    image: imageOf(rt, cam, state!.clock(), made.channel, airless),
    camera: cam,
    allocated,
    view: size,
    preExposureRatio: preExposureOf(rt).now / view.last.preExposure,
    sceneDepth: depthView,
    // The fog drawn into textures of its own takes the clouds in its first level, not the lit image.
    hdr: made.key.debugView === 0 ? (separate ?? hdrView) : hdrView,
    air: {
      lights: lights.buffer,
      ...air,
      fog: fogReadOf(rt) ?? deferred.placeholders.fog,
    },
    material: entries,
    noise: made.maps.noise,
    extra: extraOf(rt, view, made, shade),
    hazeMaps: { maps: made.maps, cloudShadow: shade },
  }
}

/**
 * The clouds of the image over `rt`'s lit image, on `encoder`: after the sky and before the
 * transparents. Nothing is made, encoded or kept where the view draws no cloud or its atmosphere is
 * not drawn yet, nor while the sky is not shown (`skyShown`, what the view held given back): its programs are asked then, and the
 * sky landed once every part of it is ready (`followSkyLanding`). The image waits (no cloud, the history untouched) for the material's textures to be
 * generated, and for the programs it needs to be compiled — drawn meanwhile with those the view
 * last drew with where they serve, never a frame held after the first image (`cloudDrawnWith`).
 * `water`: the single-layer water is shaded over the image and the camera is not under it — the
 * clouds are composed after it (`composeDeferredClouds`).
 */
export function encodeClouds(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  air: boolean,
  water: boolean,
) {
  const part = drawnPart(rt)
  const stands = cloudAirOf(rt, air)
  // The sky not shown yet: no cloud drawn and none of the view kept — what a sky shown before made,
  // its images and what the translucent surfaces read of them, given back as a view of no clouds
  // does —, its programs warmed, the sky landed once all is ready.
  if (!skyShown(rt)) {
    disposeCloudView(rt.gpu)
    if (skyAwaitsLanding(rt)) followSkyLanding(rt, cloudsReady(rt, device, cam, part, stands))
    return
  }
  if (!part || !stands) return disposeCloudView(rt.gpu)
  // What the translucent surfaces read of the clouds is this image's, left by its encoding.
  if (rt.gpu.clouds) rt.gpu.clouds.shown = rt.gpu.clouds.deferred = undefined
  const frame = frameOf(rt, device, encoder, cam, part, stands)
  const debug = !!frame && frame.key.debugView !== 0
  // Where the single-layer water is shaded over the image and the camera is not under it, the clouds are composed after it (`composeDeferredClouds`);
  // a debug view of the tracing, after the translucent surfaces (`encodeCloudDebugView`).
  const composition = frame ? encodeCloudView(frame, debug || water) : undefined
  const view = rt.gpu.clouds
  if (!view) return
  if (composition)
    view.deferred = debug
      ? { stage: 'translucency', compose: composition.compose }
      : { stage: 'water', ...composition }
  view.last.drawn = !!frame
  if (frame) view.last.preExposure = preExposureOf(rt).now
}
