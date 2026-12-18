import { encodePack, packedWordsOf, packResourcesOf } from './beerShadowMapPack.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { DensityVolumeField } from '../../../../sdk-core/src/contracts/densityVolumeOptions.ts'
import {
  boundingSphere,
  BEER_MAP_UNIFORM_BYTES,
  shadowLightSettingOf,
  shadowLightsOf,
  writeShadowUniforms,
  type ShadowLight,
} from './beerShadowMapGpu.ts'
import {
  ADAPTIVE_VOLUME_SHADOW_BLOCK_MARK,
  adaptiveVolumeShadowSettingsOf,
  packAdaptiveVolumeShadowMaps,
} from './liveShadingAdaptiveVolumeShadow.ts'
import { bufferOf, stepImage, type State } from './liveShadingState.ts'
import { fitAdaptiveVolumeShadowResolution } from './volumetricShadow/adaptiveVolumeShadowBlockPlan.ts'

/** The volumes placed in the image, as their shadows read them. */
type ShadowPlaced = readonly {
  toWorld: ArrayLike<number>
  centre: readonly number[]
  extent: readonly number[]
}[]

/** What one image holds for the maps of the volumes' shadows (`shadowSetup`): the lights that have one, the size of their faces, whether they are adaptive
 *  maps, how to reach the uniform, the images and the pack's job of a light, the count of volumes built into each, and the binding of a pass that builds
 *  none. One record a view, written at each image: its ways made once, reading what the record holds. */
export interface ShadowSetup {
  readonly lights: ShadowLight[]
  resolution: number
  adaptive: boolean
  readonly uniformOf: (rank: number) => GPUBuffer
  readonly imageOf: (key: string, size: readonly [number, number]) => GPUTexture
  readonly jobOf: (rank: number) => GPUBuffer
  readonly built: Map<number, number>
  readonly stand: { uniform: GPUBuffer; previous: GPUTextureView; out: GPUTextureView }
}

/** A view's setup and what its ways read: the view, the device, the settings and the beer maps' format of the image, the faces of its lights, and the
 *  textures the stand-in's views were made on. */
interface HeldSetup extends ShadowSetup {
  held: State
  device: GPUDevice
  settings: (field: DensityVolumeField) => number
  beerFormat: GPUTextureFormat
  readonly faces: number[]
  readonly kinds: (kind: number) => boolean
  standOf: { previous?: GPUTexture; out?: GPUTexture }
}

const setups = new WeakMap<State, HeldSetup>()

/** The setup of the view `held`, made at its first ask (`newSetup`, apart: its closures capture the
 *  record, and a call holding them made its scope at each image, the setup standing or not). */
function setupOf(held: State, device: GPUDevice) {
  let setup = setups.get(held)
  if (!setup) setups.set(held, (setup = newSetup(held, device)))
  return setup
}

/** The setup of `setupOf`, made once a view. */
function newSetup(held: State, device: GPUDevice) {
  const made = {
    lights: [],
    resolution: 0,
    adaptive: false,
    built: new Map(),
    stand: { uniform: undefined, previous: undefined, out: undefined },
    held,
    device,
    settings: undefined,
    beerFormat: 'rgba16float',
    faces: [],
    standOf: {},
  } as unknown as Mutable<HeldSetup>
  made.uniformOf = (rank) =>
    bufferOf(
      made.held,
      made.device,
      `beer map ${rank}`,
      BEER_MAP_UNIFORM_BYTES,
      GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    )
  made.imageOf = (key, size) => stepImage(made.held, made.device, key, size, made.beerFormat)
  made.jobOf = (rank) =>
    bufferOf(
      made.held,
      made.device,
      `beer map pack ${rank}`,
      16,
      GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    )
  made.kinds = (kind) => !!made.settings(shadowLightSettingOf(kind))
  return made
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] }

/** The resolution of the maps' faces: the setting's, halved where the maps keep lists of samples
 *  until their lists and blocks fit the device's largest binding; the setting's where no light has a map. */
function shadowResolution(setup: HeldSetup) {
  const { settings, lights, faces } = setup
  const requested = settings('densityVolumesShadowsResolution')
  // The voxel grids' shadows are lists of samples too, whichever map they are kept in.
  const listed = setup.adaptive || settings('densityVolumesShadowsPipeline') === 1
  if (!listed || !lights.length) return requested
  let slices = 0
  for (let k = 0; k < lights.length; k++) {
    faces[k] = lights[k].faces
    slices = Math.max(slices, lights[k].slice)
  }
  if (faces.length !== lights.length) faces.length = lights.length
  return fitAdaptiveVolumeShadowResolution(
    requested,
    faces,
    adaptiveVolumeShadowSettingsOf(settings).maxSampleCount,
    setup.device.limits.maxStorageBufferBindingSize,
    2 + slices,
  )
}

/** The binding of a pass that builds no map: the stand-in's uniform and the views of the scene's stand-ins of the beer map, made again only with them. */
function writeStand(setup: HeldSetup) {
  const { held, device, stand, standOf } = setup
  const usage = GPUBufferUsage.UNIFORM
  stand.uniform = bufferOf(held, device, 'beer map stand-in', BEER_MAP_UNIFORM_BYTES, usage)
  const previous = held.scene.standBeer!,
    out = held.scene.standBeerOut.get(setup.beerFormat)!
  if (standOf.previous !== previous) stand.previous = (standOf.previous = previous).createView()
  if (standOf.out !== out) stand.out = (standOf.out = out).createView()
}

/** What one image holds for the maps of the volumes' shadows (`ShadowSetup`), the view's record written again: the lights that have one, the size of
 *  their faces, how to reach the uniform and the images of a light, the count of volumes built into each, and the binding of a pass that builds none.
 *  The uniforms are written here (`placed` is given in the `shadows` phase only). */
export function shadowSetup(
  held: State,
  device: GPUDevice,
  rt: WebgpuPagesRuntime,
  placed: ShadowPlaced | undefined,
  settings: (field: DensityVolumeField) => number,
  beerFormat: GPUTextureFormat,
  /** Whether the device can bind the program that builds the adaptive map for every volume placed; else the maps are the Beer maps. */
  adaptiveFits = true,
): ShadowSetup {
  const setup = setupOf(held, device)
  setup.held = held
  setup.device = device
  setup.settings = settings
  setup.beerFormat = beerFormat
  // No light has a map to make while the volumes cast no shadows (the grids of the voxel-grid pipeline are still built), nor
  // while the lights are off (`lampsOn`), whatever slices the last plan left them.
  const { lights } = setup
  if (placed && settings('densityVolumesShadows') && rt.lights.lampsOn)
    shadowLightsOf(rt.lights.store, setup.kinds, lights)
  else if (lights.length) lights.length = 0
  // The adaptive maps keep samples a texel: their resolution is halved until their lists and blocks fit the device's largest binding.
  setup.adaptive = adaptiveFits && settings('densityVolumesShadowsType') === 0
  setup.resolution = shadowResolution(setup)
  if (placed && lights.length)
    writeShadowUniforms(device, lights, setup.uniformOf, {
      resolution: setup.resolution,
      sphere: boundingSphere(placed),
      near: settings('densityVolumesShadowsNearClippingDistance'),
      precision: setup.adaptive
        ? ADAPTIVE_VOLUME_SHADOW_BLOCK_MARK
        : settings('densityVolumesShadowsPrecision'),
    })
  writeStand(setup)
  if (setup.built.size) setup.built.clear()
  return setup
}

/** Packs the maps the image built into the buffer the lit passes read (`densityVolumeShadowBufferOf`); none left where there are none. */
export function packShadowMaps(
  held: State,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  precision: number,
  jobOf: (rank: number) => GPUBuffer,
) {
  if (!held.maps.length) {
    held.packedMaps = undefined
    return
  }
  held.pack ??= packResourcesOf(device)
  held.packedMaps = bufferOf(
    held,
    device,
    'beer maps packed',
    packedWordsOf(held.maps, precision) * 4,
    GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  )
  encodePack({
    device,
    encoder,
    resources: held.pack,
    packed: held.packedMaps,
    maps: held.maps,
    precision,
    jobOf,
  })
}

/** Packs the adaptive maps the image built into the buffer the lit passes read (`packAdaptiveVolumeShadowMaps`); none left where there are none. */
export function packAdaptiveMaps(
  held: State,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  shadow: ShadowSetup,
  settings: (field: DensityVolumeField) => number,
) {
  held.maps = []
  held.packedMaps = packAdaptiveVolumeShadowMaps({
    held,
    device,
    encoder,
    settings,
    resolution: shadow.resolution,
    lights: shadow.lights,
    built: shadow.built,
    uniformOf: shadow.uniformOf,
  })
}
