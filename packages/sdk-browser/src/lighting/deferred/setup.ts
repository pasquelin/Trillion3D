import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { createFloatAtlas } from '../../gpu/core/floatAtlas.ts'
import { LIGHT_SHAFT_NO_MASK } from '../lightShafts/layout.ts'
import { standInBuffer, standInTexture } from '../../gpu/core/standIns.ts'
import { loadOnlyUsage } from '../../gpu/core/loadOnlyTarget.ts'
import { arrayView } from '../../gpu/core/textureViews.ts'
import { BOUNCE_ATLAS_FORMAT } from '../bounce/atlas.ts'
import { BOUNCE_GRID_BYTES } from '../bounce/uniform.ts'
import { BEND_MAX_LAYERS } from '../contactShadow/bendDispatches.ts'
import {
  PAGED_SHADOW_PROJECTION_RECORD_BYTES,
  PAGED_SHADOW_UNIFORMS_BYTES,
} from '../shadows/pagedShadow/constants.ts'
import { PAGED_SHADOW_SUN_MASK_FORMAT } from '../shadows/pagedShadow/projection/maskFormat.ts'
import { PAGED_SHADOW_PROJECTION_VIEW_BYTES } from '../shadows/pagedShadow/projection/projectionView.ts'
import { HDR_FORMAT } from '../../scene/targetFormats.ts'
import { REFLECTION_TARGET_LAYERS } from '../reflections/weight.ts'
import { VIEW_PROBE_FORMATS } from '../bounce/screen/viewProbeLayout.ts'
import { AO_OCCLUSION_FORMAT } from './ambientOcclusionWgsl.ts'
import { VOLUMETRIC_LIGHT_FORMAT } from './volumetricLightWgsl.ts'
import { createFogStandIns } from '../fog/read.ts'
import { DFAO_READ_WORDS } from '../distanceField/ao/readWgsl.ts'
import { createNoFieldRead } from '../distanceField/view.ts'
import { createLightPatternStandIns } from '../lightPattern/standIns.ts'
import { postSamplers } from '../../gpu/core/postSamplers.ts'
import { rectAtlasStandIn } from '../rectLightAtlas/bindings.ts'
import { BLUE_NOISE_FORMAT } from '../../gpu/noise/blueNoiseTextures.ts'
import { SURFACE_WORDS_FORMAT } from '../../materials/surface/surfaceOutputs.ts'

/**
 * Contract substitute resources: an empty tile list, the sun's empty list, a probe
 * grid at zero, the paged shadow maps' stand-ins, and what the fog is read through where the scene
 * has no cubemap and the image builds no volume (`createFogStandIns`). A device without
 * the maps keeps valid bindings, the light simply unshadowed; a frame without bounce reads zero
 * probes, hence zero indirect light. The blend pass borrows the same substitutes.
 */
export type DeferredPlaceholders = ReturnType<typeof createDeferredPlaceholders>

/** The empty light tiles, the sun's empty list (no directional light), the probe grid at zero and its cell table (`createDeferredPlaceholders`). */
function createContractStandIns(device: GPUDevice) {
  const tiles = standInBuffer(device, 'Trillion3D empty light tiles', 256, GPUBufferUsage.STORAGE)
  // A count of zero: the sun's pass finds no directional light.
  const sunRanks = standInBuffer(device, 'Trillion3D empty sun ranks', 16, GPUBufferUsage.STORAGE)
  // The substitute carries the size of `BounceGrid`, read where the struct is written: a binding
  // smaller than what the shader declares is refused by validation, and the device is lost.
  // At zero, the probe count is too: no program finds a probe in it.
  const bounceGrid = standInBuffer(
    device,
    'Trillion3D empty bounce grid',
    BOUNCE_GRID_BYTES,
    GPUBufferUsage.UNIFORM,
  )
  const probes = standInTexture(device, 'Trillion3D empty bounce cell table', BOUNCE_ATLAS_FORMAT)
  return {
    tiles,
    sunRanks,
    bounceGrid,
    probes: arrayView(probes),
    destroy() {
      tiles.destroy()
      sunRanks.destroy()
      bounceGrid.destroy()
      probes.destroy()
    },
  }
}

/** The sky light's field-sky occlusion where the image drew none: a cell and the uniform that describes it, which
 *  the resolve never reads (its program holds no code for it, or its flag says none applies). */
function createSkyOcclusionStandIns(device: GPUDevice) {
  const dfaoBent = standInBuffer(
    device,
    'Trillion3D empty sky light occlusion',
    16,
    GPUBufferUsage.STORAGE,
  )
  const dfaoRead = standInBuffer(
    device,
    'Trillion3D empty sky light occlusion read',
    DFAO_READ_WORDS * 4,
    GPUBufferUsage.UNIFORM,
  )
  // A row of no bytes: the read answers 1 (`capsuleIndirectAt`).
  const capsuleIndirect = standInBuffer(
    device,
    'Trillion3D empty indirect body shadows',
    16,
    GPUBufferUsage.STORAGE,
  )
  return {
    views: { skyShadowing: { bent: dfaoBent, params: dfaoRead }, capsuleIndirect },
    destroy() {
      dfaoBent.destroy()
      dfaoRead.destroy()
      capsuleIndirect.destroy()
    },
  }
}

/** The one-texel stand-ins of the lit image's own inputs: the reflection, the view probes' light, the ambient occlusion and the lightmap's light. */
function createLitImageStandIns(device: GPUDevice) {
  // One texel of zero: what a resolve bound before its reflection target reads.
  const reflection = standInTexture(device, 'Trillion3D empty reflection', HDR_FORMAT, {
    storage: true,
    layers: REFLECTION_TARGET_LAYERS,
  })
  // One texel of zero, its occlusion too: what a resolve reads of the view probes where none ran, and
  // takes the sky light's irradiance instead (`screenIndirectAt`).
  const screenIndirect = standInTexture(
    device,
    'Trillion3D empty screen indirect',
    VIEW_PROBE_FORMATS.history,
  )
  // One texel of zero, read as storage: the short-range global illumination a resolve reads where the view probes gathered none, which adds none.
  const screenNearBounce = standInTexture(
    device,
    'Trillion3D empty short-range global illumination',
    VIEW_PROBE_FORMATS.nearBounce,
    { storage: true },
  )
  // The same two as an array of one layer, what a resolve of several closures reads where the probes gathered none of them (it then reads the first closure's).
  const screenIndirectClosures = standInTexture(
    device,
    'Trillion3D empty screen indirect closures',
    VIEW_PROBE_FORMATS.history,
  )
  const screenNearBounceClosures = standInTexture(
    device,
    'Trillion3D empty short-range global illumination closures',
    VIEW_PROBE_FORMATS.nearBounce,
  )
  // One texel of zero: what a resolve reads of the ambient occlusion where the image drew none, and applies none
  // of (`DeferredLighting.setAmbientOcclusion`).
  const ambientOcclusion = standInTexture(
    device,
    'Trillion3D empty ambient occlusion',
    AO_OCCLUSION_FORMAT,
  )
  // One texel of zero: the baked light volume's light where the image gathered none, which adds none
  // (`volumetricLightWgsl.ts`).
  const volumetricLight = standInTexture(
    device,
    'Trillion3D empty baked light volume light',
    VOLUMETRIC_LIGHT_FORMAT,
  )
  return {
    views: {
      reflection: reflection.createView(),
      screenIndirect: screenIndirect.createView(),
      screenNearBounce: screenNearBounce.createView(),
      screenIndirectClosures: screenIndirectClosures.createView({ dimension: '2d-array' }),
      screenNearBounceClosures: screenNearBounceClosures.createView({ dimension: '2d-array' }),
      ambientOcclusion: ambientOcclusion.createView(),
      volumetricLight: volumetricLight.createView(),
    },
    destroy() {
      reflection.destroy()
      screenIndirect.destroy()
      screenNearBounce.destroy()
      screenIndirectClosures.destroy()
      screenNearBounceClosures.destroy()
      ambientOcclusion.destroy()
      volumetricLight.destroy()
    },
  }
}

/** The one-texel stand-ins of the images the fog and the translucent surfaces read: the light shafts' mask, the haze's volume and the surface flags. */
function createFogImageStandIns(device: GPUDevice) {
  // One white texel: the light shafts' mask where the image drew none, which multiplies the fog by 1.
  const lightShaft = standInTexture(
    device,
    'Trillion3D empty light shaft mask',
    LIGHT_SHAFT_NO_MASK.format,
    { fill: LIGHT_SHAFT_NO_MASK.fill },
  )
  // One cell of zero: the haze's volume where the image builds none; the view block says so
  // (`VIEW_SLOT.haze`) and the read answers no haze before it samples (`aerialPerspective`).
  const hazeVolume = standInTexture(device, 'Trillion3D empty haze volume', 'rgba16float', {
    dimension: '3d',
  })
  // One texel of zero: the flags a translucent surface's contact shadow ray reads where the image drew no surfaces
  // (`BLEND_BINDINGS.surfaceFlags`), those of a surface that casts.
  const surfaceFlags = standInTexture(
    device,
    'Trillion3D empty surface flags',
    SURFACE_WORDS_FORMAT,
    { storage: true },
  )
  return {
    views: {
      surfaceFlags: surfaceFlags.createView(),
      lightShaft: lightShaft.createView(),
      hazeVolume: hazeVolume.createView(),
    },
    destroy() {
      surfaceFlags.destroy()
      lightShaft.destroy()
      hazeVolume.destroy()
    },
  }
}

/** The stand-ins of the light inputs a scene may name none of: the light profiles, the contact shadows, the volumes' shadows and the ambient cubemap. */
function createLightInputStandIns(device: GPUDevice) {
  // One texel of zero: the light profiles' atlas where the scene names none, bound by the twin programs that hold the profile code
  // (`twinOf`): a lane of 0 never reads it.
  const lightProfile = standInTexture(device, 'Trillion3D empty light profile', 'r16float')
  // One texel: the screen-space contact shadows' array where the image marched none (`contactBendWgsl` takes no layer from a one-texel texture).
  const contactBend = standInTexture(
    device,
    'Trillion3D empty contact shadow wavefront',
    'r32float',
  )
  const contactBendRanks = standInBuffer(
    device,
    'Trillion3D empty contact shadow wavefront ranks',
    BEND_MAX_LAYERS * 4,
    GPUBufferUsage.UNIFORM,
  )
  // One word of zero: no light has a volume's shadow (`beerShadowMask` takes the slice past the count).
  const volumeShadowMaps = standInBuffer(
    device,
    'Trillion3D empty volume shadows',
    4,
    GPUBufferUsage.STORAGE,
  )
  // A header of four words: the toon buffer where no material is toon (`toon/buffer.ts`).
  const toonTables = standInBuffer(
    device,
    'Trillion3D empty toon tables',
    16,
    GPUBufferUsage.STORAGE,
  )
  // One texel of zero on each of the six faces, and a colour of zero: the ambient cubemap where the image sets none, bound by
  // the twin programs that hold the cube code (`twinOf`): it lights nothing.
  const ambientCube = standInTexture(device, 'Trillion3D empty ambient cubemap', 'rgba16float', {
    layers: 6,
  })
  const ambientCubeColour = standInBuffer(
    device,
    'Trillion3D empty ambient cubemap colour',
    16,
    GPUBufferUsage.UNIFORM,
  )
  return {
    views: {
      ambientCubemap: {
        view: ambientCube.createView({ dimension: 'cube' }),
        colour: ambientCubeColour,
      },
      lightProfile: {
        view: arrayView(lightProfile),
        sampler: postSamplers(device).clamped,
        rectView: rectAtlasStandIn(device).view,
        rectSampler: rectAtlasStandIn(device).sampler,
      },
      contactBend: { view: arrayView(contactBend), ranks: contactBendRanks },
      volumeShadowMaps,
      toonTables,
    },
    destroy() {
      ambientCube.destroy()
      ambientCubeColour.destroy()
      lightProfile.destroy()
      contactBend.destroy()
      contactBendRanks.destroy()
      volumeShadowMaps.destroy()
      toonTables.destroy()
    },
  }
}

/** The one-texel stand-ins of the images a resolve reads where the frame drew none. */
function createImageStandIns(device: GPUDevice) {
  const lit = createLitImageStandIns(device),
    fog = createFogImageStandIns(device),
    inputs = createLightInputStandIns(device)
  return {
    views: { ...lit.views, ...fog.views, ...inputs.views },
    destroy() {
      lit.destroy()
      fog.destroy()
      inputs.destroy()
    },
  }
}

export function createDeferredPlaceholders(device: GPUDevice) {
  const contract = createContractStandIns(device)
  // The fog's, made when a program first asks for them: a scene with no fog makes none.
  let fogStandIns: ReturnType<typeof createFogStandIns> | undefined
  const normals = createFloatAtlas(device, 'Trillion3D empty normals', 1)
  const pagedShadow = createPagedShadowPlaceholders(device)
  const skyOcclusion = createSkyOcclusionStandIns(device)
  const lightPattern = createLightPatternStandIns(device)
  // The world field's reads where the scene has none: a view block of no clipmap.
  const distanceField = createNoFieldRead(device)
  const images = createImageStandIns(device)
  return joined({
    ...pagedShadow.views,
    ...skyOcclusion.views,
    tiles: contract.tiles,
    sunRanks: contract.sunRanks,
    get fog() {
      return (fogStandIns ??= createFogStandIns(device)).read
    },
    bounceGrid: contract.bounceGrid,
    probes: contract.probes,
    lightPattern: lightPattern.read,
    distanceField,
    ...images.views,
    /** The empty normal atlas: what a transparent item without normals reads (zeros). */
    emptyNormals: normals.view,
    dispose() {
      normals.texture.destroy()
      images.destroy()
      fogStandIns?.destroy()
      pagedShadow.destroy()
      skyOcclusion.destroy()
      lightPattern.destroy()
      distanceField.destroy()
      contract.destroy()
    },
  })
}

/** The buffers that stand in for the paged shadow maps'. */
function pagedShadowStandInBuffers(device: GPUDevice) {
  const pagedShadowPageTable = standInBuffer(
    device,
    'Trillion3D empty paged shadow map page table',
    16,
    GPUBufferUsage.STORAGE,
  )
  const pagedShadowProjectionData = standInBuffer(
    device,
    'Trillion3D empty paged shadow map projection data',
    PAGED_SHADOW_PROJECTION_RECORD_BYTES,
    GPUBufferUsage.STORAGE,
  )
  // The shadowed lights' grid, read by no pixel: no light holds a slice without the maps.
  const pagedShadowLightGrid = standInBuffer(
    device,
    'Trillion3D empty paged shadow map light grid',
    4,
    GPUBufferUsage.STORAGE,
  )
  const pagedShadowUniforms = standInBuffer(
    device,
    'Trillion3D empty paged shadow map uniforms',
    PAGED_SHADOW_UNIFORMS_BYTES,
    GPUBufferUsage.UNIFORM,
  )
  const pagedShadowPool = standInBuffer(
    device,
    'Trillion3D empty paged shadow map pool',
    16,
    GPUBufferUsage.STORAGE,
  )
  const pagedShadowProjectionView = standInBuffer(
    device,
    'Trillion3D empty paged shadow map projection view',
    PAGED_SHADOW_PROJECTION_VIEW_BYTES,
    GPUBufferUsage.UNIFORM,
  )
  return {
    pagedShadowPageTable,
    pagedShadowProjectionData,
    pagedShadowLightGrid,
    pagedShadowUniforms,
    pagedShadowPool,
    pagedShadowProjectionView,
  }
}

/** The textures that stand in for the paged shadow maps'. */
function pagedShadowStandInTextures(device: GPUDevice) {
  // The local lights' mask, read by no pixel: no light holds a slice without the maps.
  const pagedShadowMask = standInTexture(
    device,
    'Trillion3D empty paged shadow map mask',
    'r32uint',
  )
  // The suns' mask, read as storage (`pagedShadowSunMask`): a share of 1, which lights.
  const pagedShadowSunMask = device.createTexture({
    label: 'Trillion3D empty paged shadow map sun mask',
    size: [1, 1, 1],
    format: PAGED_SHADOW_SUN_MASK_FORMAT,
    usage: loadOnlyUsage() | GPUTextureUsage.COPY_DST,
  })
  device.queue.writeTexture(
    { texture: pagedShadowSunMask },
    new Float32Array([1]),
    { bytesPerRow: 4 },
    [1, 1],
  )
  // Bound as storage where a blended surface's trace reads the noise by load.
  const pagedShadowBlueNoise = standInTexture(
    device,
    'Trillion3D empty paged shadow map blue noise',
    BLUE_NOISE_FORMAT,
    { storage: true },
  )
  return { pagedShadowMask, pagedShadowSunMask, pagedShadowBlueNoise }
}

/** The paged shadow maps' stand-ins: no light reads them (no light has a map without them). The
 *  resolve's local lights' mask stand-in, one zero texel, and the suns' mask stand-in, one texel of 1
 *  (lit); the projection's view and blue noise a forward pass traces with
 *  (`pagedShadowTraceFactor`): zeros. */
function createPagedShadowPlaceholders(device: GPUDevice) {
  const {
    pagedShadowPageTable,
    pagedShadowProjectionData,
    pagedShadowLightGrid,
    pagedShadowUniforms,
    pagedShadowPool,
    pagedShadowProjectionView,
  } = pagedShadowStandInBuffers(device)
  const { pagedShadowMask, pagedShadowSunMask, pagedShadowBlueNoise } =
    pagedShadowStandInTextures(device)
  const textures = [pagedShadowMask, pagedShadowSunMask, pagedShadowBlueNoise]
  return {
    views: {
      pagedShadowPageTable,
      pagedShadowProjectionData,
      pagedShadowUniforms,
      pagedShadowPool,
      pagedShadowLightGrid,
      pagedShadowMask: pagedShadowMask.createView(),
      pagedShadowSunMask: pagedShadowSunMask.createView({ dimension: '2d-array' }),
      pagedShadowProjectionView,
      pagedShadowBlueNoise: pagedShadowBlueNoise.createView(),
    },
    destroy() {
      for (const buffer of [
        pagedShadowLightGrid,
        pagedShadowPageTable,
        pagedShadowProjectionData,
        pagedShadowUniforms,
        pagedShadowPool,
        pagedShadowProjectionView,
      ])
        buffer.destroy()
      for (const texture of textures) texture.destroy()
    },
  }
}
