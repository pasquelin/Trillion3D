import { lightTransportEpoch } from '../../../frame/backend/state/lights.ts'
import { clipmapExtent } from '../../../../../sdk-core/src/lighting/worldField.ts'
import type { EngineCamera } from '../../../camera/engineCamera.ts'
import { cameraForward } from '../../../camera/forward.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { storedLightExposureOf } from '../../../post/exposure/frame.ts'
import { preExposureOf } from '../../../post/exposure/pre.ts'
import type { SkyLightReadSet } from '../../../modules/sky/read/engine.ts'
import { probeCacheTraced } from '../../bounce/wanted.ts'
import { occlusionTraced, reservoirsTraced, viewProbesTraced } from '../../bounce/screen/cast.ts'
import { viewProbeSettingsOf } from '../../bounce/screen/settingsOf.ts'
import { bounceCode } from '../../../modules/bounce/engine.ts'
import { reflectionsTraced, tracedTranslucencyTraced } from '../../reflections/wanted.ts'
import { sceneVisualizeTraced } from '../../../modules/instruments/engine.ts'
import { hardwareRayTracing } from '../../rays/hardwareRayTracing.ts'
import { castersTraced } from '../../../modules/sampledLights/engine.ts'
import { rayTracedAoTraced } from '../../../modules/ambientOcclusion/engine.ts'
import { skyLightTracedWanted } from '../../skyLightTraced/skyLightTracedGate.ts'
import { rayTracedShadowsTraced } from '../../shadows/rayTraced/rayTracedLights.ts'
import { lightProfileResources } from '../../../modules/lightProfiles/engine.ts'
import { lightProfileStandIn } from '../../lightProfile/profileStandIn.ts'
import { cloudShadowStandIn } from '../../atmosphere/cloudShadowStandIn.ts'
import type { CloudShadowSet } from '../../atmosphere/cloudShadowRead.ts'
import {
  fieldSettingsOf,
  keptStreamingView,
  imprintsKeptTo,
  surfaceFieldOf,
  surfaceHitOf,
} from '../frame.ts'
import { noiseFrame } from '../../../frame/render/noiseFrame.ts'
import {
  createSurfaceLighting,
  encodeLighting,
  settleImages,
  type LightingInputs,
} from './surfaceLighting.ts'
import { beginLighting } from './beginLighting.ts'

/**
 * THE SURFACE ATLAS'S LIGHTING IN THE FRAME: after the image's update of the cache (`../frame.ts`), the lights in their buffer
 * and the light patterns' atlas encoded, before the bounce, the light of the imprints' texels is brought up to date
 * (`surfaceLighting.ts`) from what the frame holds of the lights, the sky, the clouds' shade and the world field,
 * so that every ray that reads the cache next finds its final light. An image that did not update the cache, or whose
 * cache is not made, lights nothing; one that lights leaves the frame busy while the light settles.
 */

/** What the frame gives the lighting: the camera, the view's matrix and exposure, the sky, the clouds' shade, the light patterns. */
interface SurfaceLightingFrame {
  readonly cam: EngineCamera
  readonly viewProjection: ArrayLike<number>
  /** The view's pre-exposure, which the rays' intensity is held relative to. */
  readonly viewPreExposure: number
  readonly sky: SkyLightReadSet
  readonly cloudShadow: CloudShadowSet
  readonly lightPattern: GPUTextureView
}

/** Whether a stage casts through the scene's triangles this image, the reflections' mirror rays apart and the path tracer's, whose trace is its own (`../../../modules/pathTracing/ownRays.ts`): the reservoirs do, whatever the device's hardware, once the setting chose them over the probes, the ray traced shadows of the lights that ask for them, the ray traced ambient occlusion, the ray traced sky light, the traced translucency (its own setting is the whole gate), the scene view traced through the triangles (`visualizeHardwareRayTracing`), and the sampled lighting's shadow caster views (`sampledLightsHardwareRayTracing`). */
const tracesTriangles = (rt: WebgpuPagesRuntime, device: GPUDevice, frame: SurfaceLightingFrame) =>
  reservoirsTraced(rt) ||
  tracedTranslucencyTraced(rt) ||
  sceneVisualizeTraced(rt) ||
  rayTracedShadowsTraced(rt) ||
  rayTracedAoTraced(rt) ||
  skyLightTracedWanted(rt) ||
  castersTraced(rt) ||
  (hardwareRayTracing() &&
    (probeCacheTraced(rt) ||
      viewProbesTraced(rt) ||
      occlusionTraced(rt) ||
      !!bounceCode(rt)?.translucentBounceTraced(rt, device, frame.cam)))

/** What the lighting reads of this image (`LightingInputs.image`): its noise, its eye and view, the
 *  view beside it, its exposures, the world field's first clipmap (`field`) and the probes' reach. */
const imageOf = (
  rt: WebgpuPagesRuntime,
  frame: SurfaceLightingFrame,
  field: ReturnType<typeof fieldSettingsOf>,
): LightingInputs['image'] => ({
  noiseFrame: noiseFrame(rt),
  eye: frame.cam.eye,
  viewProjection: frame.viewProjection,
  other: keptStreamingView(),
  preExposure: storedLightExposureOf(rt),
  exposure: preExposureOf(rt).exposure,
  viewPreExposure: frame.viewPreExposure,
  firstClipmapExtent: clipmapExtent(field, 0),
  maxTraceDistance: viewProbeSettingsOf(rt).values.viewProbeMaxTraceDistance,
})

/** Lights the surface atlas for this image on `encoder`. */
export function lightSurfaceAtlas(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  frame: SurfaceLightingFrame,
) {
  const state = rt.surfaceAtlas
  const { lights } = rt
  // The cache follows the main view alone, as its update does.
  if (rt.views.active !== rt.views.main || !state?.updated || !state.atlases || !lights.buffer)
    return
  const lighting = (state.lighting ??= createSurfaceLighting())
  // Pages that were captured or copied this image have no light yet: the lighting settles from there (whether or not it lights this image).
  if (state.metrics && state.metrics.captured + state.metrics.copied > 0) {
    lighting.settle = settleImages(state.settings)
    lighting.pagesDark = true
  }
  if (!beginLighting(rt, lighting)) {
    state.busy = true
    return
  }
  const traces = tracesTriangles(rt, device, frame)
  const mirrorsAlone = !traces && reflectionsTraced(rt)
  const outcome = encodeLighting(
    lighting,
    rt,
    device,
    encoder,
    state.cache,
    state.settings,
    state.atlases,
    state.tables,
    {
      lights: lights.buffer,
      sky: frame.sky,
      cloudShadow: state.settings.surfaceAtlasDirectLightingCloudTransmittance
        ? frame.cloudShadow
        : cloudShadowStandIn(device),
      lightPattern: frame.lightPattern,
      lightProfile: lightProfileResources(rt) ?? lightProfileStandIn(device),
      field: surfaceFieldOf(rt, device),
      hit: surfaceHitOf(rt, device),
      feedback: state.feedback.buffer,
      direction: cameraForward<[number, number, number]>([0, 0, 0], frame.cam.world),
      transportEpoch: lightTransportEpoch(lights),
      meshReach: imprintsKeptTo(rt, state),
      probes: traces || mirrorsAlone,
      mirrorsAlone,
      image: imageOf(rt, frame, fieldSettingsOf(rt, state)),
    },
  )
  // The frame is not held while the light is still reaching the pages, nor while the lighting waits for its programs.
  state.busy = state.busy || outcome === 'waiting' || (outcome === 'lit' && lighting.settle > 0)
}
