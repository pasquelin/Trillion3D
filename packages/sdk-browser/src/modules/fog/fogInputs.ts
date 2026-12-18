import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import type { VolumetricFogValues } from '../../../../sdk-core/src/contracts/volumetricFogOptions.ts'
import type { ResolvedVolumetricFog } from '../../../../sdk-core/src/scene/core/fogVolumetric.ts'
import { cameraForward } from '../../camera/forward.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { cloudShadowStandIn } from '../../lighting/atmosphere/cloudShadowStandIn.ts'
import type { FogVolumeInputs, Scratch } from './gpu.ts'
import { fillFogStaticLight } from './staticFrame.ts'
import { newFogStaticLight } from './staticLight.ts'
import { lightPatternResources } from '../lightPatterns/engine.ts'
import { sunFogResources } from './sunFunction/frame.ts'
import { rectAtlasStandIn } from '../../lighting/rectLightAtlas/bindings.ts'
import { rectAtlasResources } from '../rectLightPictures/engine.ts'
import { opaquePyramidOf } from '../../lighting/reflections/frame.ts'
import { pagedShadowOrStandIns } from '../../lighting/shadows/pagedShadow/frame/pagedShadowConsumers.ts'
import { sampledVolumeFog } from '../sampledLights/engine.ts'
import { noiseFrame } from '../../frame/render/noiseFrame.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { viewProj } from '../../frame/backend/helpers.ts'
import { shiningSunSlot } from '../../frame/backend/state/lights.ts'
import { preExposureOf } from '../../post/exposure/pre.ts'
import { directLightResources } from '../../frame/prepare/contractLight.ts'
import { cloudShadowOf } from '../../frame/render/encodeCloudShadow.ts'
import { skyLightReadOf } from '../../frame/render/skyLightState.ts'
import { fogSkyField } from '../../frame/render/encodeSkyOcclusion.ts'
import { fogGraphMaps } from '../../frame/render/fogGraphMaps.ts'
import { writeFogTracedLights } from './fogTraced.ts'
import { fogReadOf } from '../../frame/render/fogSphereGpu.ts'
import { frameRecord } from '../../frame/frameRecord.ts'

/** The matrices and vectors of the image's camera the volume reads: the inverse view-projection and
 *  the forward are written here, the rest are the engine camera's own. */
const inverse = new Float64Array(16)
const forward = new Float64Array(3)
const lightCells: [number, number] = [0, 0]
/** What stands in a camera field before the first image writes it. */
const NO_MATRIX = new Float64Array(16)
const NO_VECTOR = new Float64Array(3)

/** What the image tells the volume's passes, rewritten each image — nothing is allocated — and let
 *  go when the image is encoded (`clearFogInputs`): no GPU object is held past it. */
const inputs: Scratch<FogVolumeInputs> = frameRecord({
  camera: {
    eye: NO_VECTOR,
    forward,
    world: NO_MATRIX,
    projection: NO_MATRIX,
    viewProj: NO_MATRIX,
    inverseViewProj: inverse,
    depthViewProj: viewProj,
    near: 0,
    width: 0,
    height: 0,
    perspective: true,
  },
  medium: undefined,
  settings: undefined,
  sunRank: -1,
  lightCells,
  tracedLights: new Uint32Array(0),
  tracedOwners: [],
  tracedWords: 0,
  rays: undefined,
  frameIndex: 0,
  preExposure: 1,
  exposure: 1,
  lightingOnly: false,
  allocated: [0, 0],
  depth: undefined,
  hiz: undefined,
  field: undefined,
  volumes: undefined,
  graphMaps: undefined,
  graphClocks: undefined,
  lights: undefined,
  tiles: undefined,
  localTiles: undefined,
  cubemap: undefined,
  lightPattern: undefined,
  sunFunction: undefined,
  rectAtlas: undefined,
  cloudShadow: undefined,
  sky: undefined,
  translucentBounce: undefined,
  staticLight: newFogStaticLight(),
  lightmap: undefined,
  cut: false,
  mlVolume: undefined,
  pagedShadow: undefined,
})
/** The paged shadow maps' slot of the inputs: its own object, whose fields are let go too. */
const pagedShadowInputs: Scratch<NonNullable<FogVolumeInputs['pagedShadow']>> = frameRecord({
  pageTable: undefined,
  projectionData: undefined,
  uniforms: undefined,
  pool: undefined,
  view: undefined,
})

/** The image's camera written into the volume's inputs: the inverse view-projection and the forward are computed here. */
function writeCamera(cam: EngineCamera, size: ArrayLike<number>) {
  const camera = inputs.camera!
  invertMatrix4(inverse, cam.viewProjection)
  cameraForward(forward, cam.world)
  camera.eye = cam.eye
  camera.world = cam.world
  camera.projection = cam.projection
  camera.viewProj = cam.viewProjection
  camera.near = cam.near
  camera.width = size[0]
  camera.height = size[1]
  camera.perspective = cam.perspective === 1
  return camera
}

/** The paged shadow maps the sun's shadow reads (or their stand-ins) written into their slot of the inputs. */
function writePagedShadow(pagedShadow: ReturnType<typeof pagedShadowOrStandIns>) {
  pagedShadowInputs.pageTable = pagedShadow.pageTable
  pagedShadowInputs.projectionData = pagedShadow.projectionData
  pagedShadowInputs.uniforms = pagedShadow.uniforms
  pagedShadowInputs.pool = pagedShadow.pool
  pagedShadowInputs.view = pagedShadow.view
  return pagedShadowInputs as FogVolumeInputs['pagedShadow']
}

/**
 * The image's camera and lights written into the volume's inputs: the unjittered matrices and the
 * render matrix the depth was drawn with, the light buffer and its lists, the sun's rank, and the
 * paged shadow maps the sun's shadow reads — the very ones a blended surface binds
 * (`directLightResources`), or their stand-ins. `direct` is what the light lists encoded
 * (`encodeDirectLights`), whose columns and rows the volume's lights are read from; `cut` whether
 * the camera cut the history; the light patterns' atlas, the clouds' shade and the sky light are the
 * ones the image holds or their stand-ins, the baked light (`fillFogStaticLight`) the one the medium and
 * the view's switches let it read, the translucent light volume the one the image made earlier (`encodeTranslucentBounce`), if any. Returns the inputs whole: they stay valid until `clearFogInputs`.
 */
export function fogInputsOf(
  rt: WebgpuPagesRuntime,
  cam: EngineCamera,
  direct: ArrayLike<number>,
  device: GPUDevice,
  buffer: GPUBuffer,
  fog: { medium: ResolvedVolumetricFog; settings: VolumetricFogValues; cubemap?: GPUTextureView },
  cut: boolean,
): FogVolumeInputs {
  const { gpu, lights } = rt
  const { placeholders } = gpu.deferred!
  const contract = directLightResources(rt)
  const camera = writeCamera(cam, gpu.targetSize)
  inputs.allocated = gpu.allocatedSize
  inputs.depth = gpu.depthView
  inputs.hiz = opaquePyramidOf(rt)
  // The translucent light volume of this image, where one is made (a view without lighting makes none): its light is the sky light's
  // place in the cells, and the sky's visibility in the distance field has no use then.
  const gi = rt.views.active.overrides.lighting ? gpu.translucentBounce?.published : undefined
  inputs.translucentBounce = gi?.fogView
    ? (gi as NonNullable<FogVolumeInputs['translucentBounce']>)
    : undefined
  inputs.field = gi?.fogView ? undefined : fogSkyField(rt, camera.perspective)
  inputs.volumes = rt.context.sceneVolumes
  inputs.graphMaps = rt.context.sceneVolumes?.count ? fogGraphMaps(rt) : undefined
  inputs.graphClocks = rt.run.graphClocks
  inputs.lightingOnly = rt.run.diagnostic === 'lighting'
  inputs.lights = buffer
  inputs.tiles = contract.tiles ?? placeholders.tiles
  inputs.localTiles = (fogReadOf(rt) ?? placeholders.fog).tiles
  inputs.pagedShadow = writePagedShadow(pagedShadowOrStandIns(contract.pagedShadow, placeholders))
  inputs.sunRank = shiningSunSlot(lights)
  lightCells[0] = direct[1]
  lightCells[1] = direct[2]
  inputs.frameIndex = noiseFrame(rt)
  inputs.medium = fog.medium
  inputs.settings = fog.settings
  inputs.cubemap = fog.cubemap
  writeFogTracedLights(rt, device, fog.settings, inputs)
  const pre = preExposureOf(rt)
  inputs.preExposure = pre.now
  inputs.exposure = pre.exposure
  inputs.lightPattern = lightPatternResources(rt, 'lightPatternFog') ?? placeholders.lightPattern
  inputs.sunFunction = sunFogResources(rt, device)
  inputs.rectAtlas = rectAtlasResources(rt) ?? rectAtlasStandIn(device)
  inputs.cloudShadow = cloudShadowOf(rt) ?? cloudShadowStandIn(device)
  inputs.sky = skyLightReadOf(rt)
  fillFogStaticLight(inputs as FogVolumeInputs, rt, device, fog.medium)
  inputs.cut = cut
  inputs.mlVolume = sampledVolumeFog(rt)
  return inputs as FogVolumeInputs
}

/** The inputs let go: the scratch object holds no GPU object past the image. */
export function clearFogInputs() {
  inputs.depth =
    inputs.lights =
    inputs.tiles =
    inputs.localTiles =
    inputs.medium =
    inputs.hiz =
    inputs.mlVolume =
    inputs.cubemap =
    inputs.field =
    inputs.lightPattern =
    inputs.sunFunction =
    inputs.rectAtlas =
    inputs.cloudShadow =
    inputs.sky =
    inputs.lightmap =
    inputs.translucentBounce =
    inputs.rays =
    inputs.tracedKernel =
      undefined
  inputs.pagedShadow = undefined
  pagedShadowInputs.pageTable =
    pagedShadowInputs.projectionData =
    pagedShadowInputs.uniforms =
      undefined
  pagedShadowInputs.pool = pagedShadowInputs.view = undefined
}
