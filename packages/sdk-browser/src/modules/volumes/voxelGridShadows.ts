import { baseOf, LIGHT_FIELD } from '../../../../sdk-core/src/scene/light/fields.ts'
import { noiseFrame } from '../../frame/render/noiseFrame.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { noiseViewOn } from '../../gpu/noise/blueNoiseTextures.ts'
import { boundingSphere, type ShadowLight } from './beerShadowMapGpu.ts'
import type { FrameContext } from './liveShadingContext.ts'
import { adaptiveVolumeShadowSettingsOf } from './liveShadingAdaptiveVolumeShadow.ts'
import { bufferOf } from './liveShadingState.ts'
import {
  beerFaceBasis,
  orthographicShadowToWorld,
  perspectiveShadowToWorld,
} from './volumetricShadow/shadowFaceMatrix.ts'
import { adaptiveVolumeShadowListBytes } from './volumetricShadow/adaptiveVolumeShadowBlockPlan.ts'
import {
  encodeConvertVolumetricToBeer,
  encodeRenderVolumetricShadowMap,
  packRenderParams,
} from './volumetricShadow/volumetricShadowEncode.ts'
import {
  volumetricShadowPassesOf,
  type BeerFormat,
} from './volumetricShadow/volumetricShadowPasses.ts'
import { encodeFrustumGrid, type FrustumGrid } from './voxelGrid/frustumGridBuild.ts'
import { STORAGE, UNIFORM } from './voxelGrid/bufferUsage.ts'
import { VG_GRID_PARAMS_BYTES } from './voxelGrid/gridEvalWgsl.ts'
import { gridParamsOf } from './voxelGrid/gridParamsOf.ts'
import { VG_PARAMS_STRIDE, voxelGridPassesOf } from './voxelGrid/gridPasses.ts'
import { encodeOrthoGrid, type OrthoGrid } from './voxelGrid/orthoGridBuild.ts'
import type { GridBuildEnvironment } from './voxelGrid/gridRasterize.ts'
import {
  frustumSettingsOf,
  orthoSettingsOf,
  SHADOW_GRID_BUILD,
  shadowGridOptionsOf,
} from './voxelGridSettings.ts'
import { gridSourcesOf } from './voxelGridSources.ts'
import { gridViewOf } from './voxelGridView.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'

/** The voxel grids an image built, for the passes after it (the shadow maps rendered through them, the diagnostic view of their transmittance). */
export interface VoxelGrids {
  readonly ortho?: OrthoGrid
  readonly frustum?: FrustumGrid
}

/** What the passes that build the grids ask of the frame (`GridBuildEnvironment`). */
function gridEnvironmentOf(c: FrameContext): GridBuildEnvironment {
  const { device, held } = c
  return {
    device,
    encoder: c.encoder,
    passes: voxelGridPassesOf(device),
    bufferOf: (key, size, usage) => bufferOf(held, device, key, size, usage),
    noiseView: noiseViewOn(device),
    maxBinding: device.limits.maxStorageBufferBindingSize,
    mostGroups: device.limits.maxComputeWorkgroupsPerDimension,
  }
}

/**
 * The grids of the volumes of the image built: the
 * ortho grid always, the frustum grid where the build asks for it (the shadows' does not), none where the volumes are not ready or meet no view.
 */
function encodeVoxelGrids(c: FrameContext): VoxelGrids {
  const sources = gridSourcesOf(c)
  if (!sources) return {}
  const env = gridEnvironmentOf(c)
  const { view, orthographic, outwardPlanes } = gridViewOf(c)
  const shared = {
    ...env,
    view,
    sources,
    options: shadowGridOptionsOf(c.settings),
    frame: noiseFrame(c.rt) % 8,
  }
  const jitter = !!c.settings('densityVolumesShadowsJitter')
  const ortho =
    c.settings('densityVolumesOrthoGrid') && SHADOW_GRID_BUILD.orthoGrid
      ? encodeOrthoGrid({
          ...shared,
          orthographic,
          planes: outwardPlanes,
          settings: orthoSettingsOf(c.settings),
          jitter,
        })
      : undefined
  const frustum =
    c.settings('densityVolumesFrustumGrid') && SHADOW_GRID_BUILD.frustumGrid
      ? encodeFrustumGrid({ ...shared, settings: frustumSettingsOf(c.settings), jitter })
      : undefined
  return { ortho, frustum }
}

/** A light's place and direction as the light buffer holds them. */
function lightOf(c: FrameContext, rank: number) {
  const packed = c.rt.lights.store.packed
  const at = baseOf(rank)
  const read = (field: number) =>
    [packed[at + field], packed[at + field + 1], packed[at + field + 2]] as const
  return { position: read(LIGHT_FIELD.position), direction: read(LIGHT_FIELD.direction) }
}

/** The debug strip the render of a map writes the transmittance of one face to: a texture of the map's format, kept by size. */
function debugStripOf(c: FrameContext, resolution: number) {
  const key = `grid shadow debug ${c.beerFormat} ${resolution}`
  let texture = c.held.caches.get(key)
  if (!texture) {
    for (const [other, old] of c.held.caches) {
      if (!other.startsWith('grid shadow debug ')) continue
      // The image being encoded may still name it.
      retire(c.device, old)
      c.held.caches.delete(other)
    }
    texture = c.device.createTexture({
      label: 'Trillion3D density volume grid shadow debug',
      size: [resolution, resolution],
      format: c.beerFormat,
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT,
    })
    c.held.caches.set(key, texture)
  }
  return texture.createView()
}

/**
 * The volumetric shadow map of a light rendered through the grids: a list of samples a texel of each
 * face, the face's rays those of the light's Beer map (`beerFaceBasis`: the same texels, the same distances), started `densityVolumesShadowsNearClippingDistance`
 * from a local light and marched through the grids. The lists are what the adaptive map is compressed from, or, for the beer map, what its first and
 * last sample make a texel of.
 */
function encodeLightMap(c: FrameContext, light: ShadowLight, grids: VoxelGrids, mostBytes: number) {
  const { device, held, settings, shadow, encoder } = c
  const { resolution } = shadow
  const adaptiveVolumeShadow = adaptiveVolumeShadowSettingsOf(settings)
  const bytes = adaptiveVolumeShadowListBytes(
    resolution,
    light.faces,
    adaptiveVolumeShadow.maxSampleCount,
  )
  if (bytes > device.limits.maxStorageBufferBindingSize) return
  const { position, direction } = lightOf(c, light.rank)
  const lists = shadow.adaptive
    ? bufferOf(held, device, `adaptiveVolumeShadow ${light.rank} list 0`, bytes, STORAGE)
    : bufferOf(held, device, 'grid shadow lists', mostBytes, STORAGE)
  const stand = bufferOf(held, device, 'grid stand-in', 16, STORAGE)
  const format: BeerFormat = c.beerFormat === 'rgba32float' ? 'rgba32float' : 'rgba16float'
  const passes = volumetricShadowPassesOf(device, format)
  encodeRenderVolumetricShadowMap({
    device,
    encoder,
    passes,
    kind: 'light',
    resolution: [resolution, resolution],
    faces: light.faces,
    params: packRenderParams({
      resolution: [resolution, resolution],
      maxSampleCount: adaptiveVolumeShadow.maxSampleCount,
      jitter: !!settings('densityVolumesJitter'),
      stepSize: settings('densityVolumesShadowsStepSize'),
      maxStepCount: settings('densityVolumesMaxStepCount'),
      debugTweak: settings('densityVolumesShadowsDebugTweak'),
      frameIndexMod8: noiseFrame(c.rt) % 8,
      absoluteError: adaptiveVolumeShadow.absoluteError,
      relativeError: adaptiveVolumeShadow.relativeError,
      compress: adaptiveVolumeShadow.compress,
      // The rays go through the texels' centres, as the beer map's do.
      temporalJitter: [0.5, 0.5],
      distanceFrom: light.directional ? undefined : position,
      shadowToWorld: shadowToWorldOf(c, light, position, direction),
    }),
    gridParams: gridParamsOf(grids.ortho, grids.frustum),
    uniform: bufferOf(
      held,
      device,
      `grid shadow parameters ${light.rank}`,
      VG_PARAMS_STRIDE,
      UNIFORM,
    ),
    gridUniform: bufferOf(held, device, 'grid shadow grids', VG_GRID_PARAMS_BYTES, UNIFORM),
    storage: gridStorageOf(grids, stand),
    lists,
    debugView: debugStripOf(c, resolution),
    noiseView: noiseViewOn(device),
  })
  if (!shadow.adaptive)
    encodeConvertToBeer(c, light, passes, lists, adaptiveVolumeShadow.maxSampleCount)
  shadow.built.set(light.rank, 1)
}

/** The shadow-to-world matrix of each face of `light`'s map, the faces of its Beer map (`beerFaceBasis`). */
function shadowToWorldOf(
  c: FrameContext,
  light: ShadowLight,
  position: readonly [number, number, number],
  direction: readonly [number, number, number],
) {
  const { settings } = c
  const sphere = boundingSphere(c.placed)
  const near = settings('densityVolumesShadowsNearClippingDistance')
  return Array.from({ length: light.faces }, (_, face) => {
    const basis = beerFaceBasis(
      { directional: light.directional, position, direction },
      face,
      sphere,
    )
    return light.directional
      ? orthographicShadowToWorld(basis, sphere[3], 2 * sphere[3])
      : perspectiveShadowToWorld(basis, [1, 1], near, settings('densityVolumesMaxTraceDistance'))
  })
}

/** The grids' buffers the render binds, in its order; `stand` for those of a grid not built. */
const gridStorageOf = (
  grids: VoxelGrids,
  stand: GPUBuffer,
): readonly [GPUBuffer, GPUBuffer, GPUBuffer, GPUBuffer, GPUBuffer] => [
  grids.ortho?.topLevel ?? stand,
  grids.ortho?.indirectionGrid ?? stand,
  grids.ortho?.extinction ?? stand,
  grids.frustum?.topLevel ?? stand,
  grids.frustum?.extinction ?? stand,
]

/** `light`'s Beer map made of the first and last sample of each texel's list in `lists`. */
function encodeConvertToBeer(
  c: FrameContext,
  light: ShadowLight,
  passes: ReturnType<typeof volumetricShadowPassesOf>,
  lists: GPUBuffer,
  maxSampleCount: number,
) {
  const { device, held, shadow, encoder } = c
  const { resolution } = shadow
  encodeConvertVolumetricToBeer({
    device,
    encoder,
    passes,
    beerView: shadow
      .imageOf(`beer ${light.rank} 0`, [resolution * light.faces, resolution])
      .createView(),
    resolution: [resolution, resolution],
    faces: light.faces,
    maxSampleCount,
    lists,
    uniform: bufferOf(held, device, `grid shadow convert ${light.rank}`, VG_PARAMS_STRIDE, UNIFORM),
    clear: false,
  })
}

/**
 * The shadows phase through the voxel grids: the grids built, then, where the volumes cast shadows, the map of every
 * light that has one rendered through them and kept in the map the setting names. The grids are kept for the diagnostic view of their transmittance.
 */
export function encodeVoxelGridShadows(c: FrameContext) {
  const grids = encodeVoxelGrids(c)
  c.held.voxelGrids = grids
  if (!c.settings('densityVolumesShadows') || !(grids.ortho || grids.frustum)) return
  // One list buffer serves every light in turn, large enough for the largest.
  const adaptiveVolumeShadow = adaptiveVolumeShadowSettingsOf(c.settings)
  const mostBytes = maxOf(
    c.shadow.lights.map((light) =>
      adaptiveVolumeShadowListBytes(
        c.shadow.resolution,
        light.faces,
        adaptiveVolumeShadow.maxSampleCount,
      ),
    ),
  )
  for (const light of c.shadow.lights) encodeLightMap(c, light, grids, mostBytes)
}
