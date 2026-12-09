/**
 * THE SAMPLED LIGHTING OF AN IMAGE, as far as its samples (the first lot of its passes): `encodeSampledLights` classifies the surfaces into
 * tiles (`tileBitmaskWgsl`), cuts the tiles of the view and of the downsampled view into a list a mode and writes the arguments of the
 * dispatches over them (`tileListsWgsl`, `tileArgsWgsl`), draws the samples of the downsampled pixels (`samplingWgsl`; the empty tiles
 * cleared by `clearSamplesWgsl`) and sets the tiles' hashes of the lights they saw, which guide the next image (`hashWgsl`). It returns the
 * samples and the rays the later passes trace and shade.
 */
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { followsLast } from '../../frame/loop/imageNumber.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import {
  computeBufferEntry,
  computeSamplerEntry,
  computeStorageTextureEntry,
  computeTextureEntry,
  COMPUTE,
} from '../../gpu/core/computeBindings.ts'
import { preparedComputeStage, startedComputeStage } from '../../gpu/core/computeStages.ts'
import { swappedPipeline, type LandingGate } from '../../lighting/deferred/compileLedger.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { hasFloat32Filterable } from '../../gpu/core/float32Filterable.ts'
import { PHYSICAL_LOBES_TARGET } from '../../materials/surface/physicalLobes.ts'
import { SUBSURFACE_TARGET } from '../../materials/surface/subsurface.ts'
import { stageSwapped, type PreparedPipeline } from '../../lighting/deferred/fullscreen.ts'
import { DEFERRED_BINDINGS } from '../../lighting/deferred/bindings.ts'
import { cutsIn, variantLabel, type ContractKey } from '../../lighting/deferred/contractCuts.ts'
import { createPassGroup } from '../../lighting/deferred/passGroup.ts'
import { CLASS_CUTS } from '../../lighting/deferred/litSurfaceWgsl.ts'
import { TILE_CLASS, TILE_CLASSES, type TileClass } from '../../lighting/deferred/tileClass.ts'
import { lightPatternLayoutEntry } from '../../lighting/lightPattern/bindings.ts'
import {
  lightProfileLayoutEntries,
  type LightProfileResources,
} from '../../lighting/lightProfile/profileBindings.ts'
import { reflectionLayout } from '../../lighting/rays/view/layouts.ts'
import { FRONT_TRACED_FORMAT } from '../../lighting/reflections/frontLayer.ts'
import { SAMPLED_BINDINGS } from '../../lighting/lightSampling/bindings.ts'
import {
  createLightComplexity,
  type ComplexityImage,
  type ComplexityRequest,
} from './debug/complexity/replay.ts'
import {
  COMPACT_ARGS_ENTRY,
  COMPACT_ENTRY,
  compactArgsAt,
  compactArgsWgsl,
  compactWgsl,
} from './compactWgsl.ts'
import {
  SOFTWARE_FIELD_BINDING,
  SOFTWARE_TRACE_ENTRY,
  softwareTraceWgsl,
} from './softwareTraceWgsl.ts'
import { globalReadLayoutEntries, type GlobalFieldRead } from '../../lighting/distanceField/view.ts'
import {
  PAGED_SHADOW_TRACE_BINDING,
  PAGED_SHADOW_TRACE_ENTRY,
  pagedShadowTraceSamplesWgsl,
} from './pagedShadowTraceWgsl.ts'
import { SPATIAL_ENTRY, spatialWgsl } from './spatialWgsl.ts'
import { TEMPORAL_ENTRY, temporalWgsl } from './temporalWgsl.ts'
import { SHADING_ENTRY, shadingWgsl } from './shadingWgsl.ts'
import { SCREEN_TRACE_ENTRY, screenTraceWgsl } from './screenTraceWgsl.ts'
import { CLEAR_RESOLVED_ENTRY, clearResolvedWgsl } from './clearResolvedWgsl.ts'
import {
  FILTER_HASH_ENTRY,
  filterHashWgsl,
  HASH_ENTRY,
  hashFilterOn,
  hashWgsl,
} from './hashWgsl.ts'
import {
  SAMPLED_GROUP,
  guideRatiosAt,
  ranksAt,
  guideWords,
  createSampledGeometry,
  writeSampledGeometry,
  tileArgsAt,
  tileArgsBytes,
  tileListWords,
  type SampledGeometry,
  type SampledGeometryRecord,
} from '../../lighting/lightSampling/layout.ts'
import { FRONT_LIGHT_BINDINGS, FRONT_LIGHT_ENTRY, frontLightWgsl } from './frontLightWgsl.ts'
import { FRONT_MARK } from '../../lighting/lightSampling/frontMark.ts'
import {
  SAMPLED_PARAMS_WORDS,
  sampledParamsWords,
  writeSampledParams,
  type SampledImage,
  type SampledParamsWords,
} from '../../lighting/lightSampling/paramsWgsl.ts'
import {
  HAIR_SURFACE_OCCLUSION,
  HAIR_SURFACE_TRACE_ENTRY,
  HAIR_SURFACE_TRACE_SETTINGS,
  hairSurfaceTraceWgsl,
} from './hairSurfaceTraceWgsl.ts'
import type { HairVoxelSet, HairVoxelSettings } from '../hair/view/engine.ts'
import {
  SAMPLED_TILE,
  SAMPLED_TILE_MODES,
  sampledDownsampleFactor,
  sampledSamplesForInput,
  sampledSettingsOf,
  sampledSoftShadows,
  type SampledInput,
  type SampledLightsSettings,
  type WrittenSampledSettings,
} from '../../lighting/lightSampling/parameters.ts'
import { CLEAR_ENTRY, SAMPLE_ENTRY, clearSamplesWgsl, samplingWgsl } from './samplingWgsl.ts'
import { idleTooLong } from '../../gpu/core/idleKeep.ts'
import {
  TILE_ARGS_ENTRY,
  TILE_BITMASK_ENTRY,
  TILE_LISTS_ENTRY,
  tileArgsWgsl,
  tileBitmaskWgsl,
  tileListsWgsl,
} from './tileWgsl.ts'
import {
  FRONT_TILE_ARGS_ENTRY,
  FRONT_TILE_LIST_ENTRY,
  frontTileArgsWgsl,
  frontTileListWgsl,
} from './frontTilesWgsl.ts'
import type { FrontTiles } from '../../lighting/reflections/frontTiles.ts'
import { geometryLayoutEntries } from './geometryLayout.ts'
import { madeOnce as lazily } from '../../gpu/core/madeOnce.ts'

const B = SAMPLED_BINDINGS
const D = DEFERRED_BINDINGS
const PASS: GPUComputePassDescriptor = { label: 'Trillion3D sampled lights' }

/** Which passes of an image `encode` records: the samples' (tiles, lists, the draw of the lights), the traces' (the rays, the hash of what each tile saw), or both. */
export type SampledPhase = 'all' | 'samples' | 'traces'

/** What an image of the sampled lighting reads of the frame. */
interface SampledSurface {
  /** The colours and the words, every layer of each (`SurfaceBuffer.stores`). */
  stores(): readonly [GPUTextureView, GPUTextureView]
  /** The views of the surfaces, the emission and occlusion's at 2 (`SurfaceBuffer.views`). */
  views(): readonly GPUTextureView[]
  readonly subsurfaceView: GPUTextureView
  readonly lobesView: GPUTextureView
}

export interface SampledLightsInputs {
  surface: SampledSurface
  depth: GPUTextureView
  /** The view's uniform (`VIEW_WGSL`). */
  view: GPUBuffer
  /** The declared lights, the lists of the light grid, the ranks of the directional lights in the light buffer, the light patterns' atlas and
   *  the light profiles (none where the key says the scene has none). */
  lights: GPUBuffer
  tiles: GPUBuffer
  sunRanks: GPUBuffer
  /** The toon buffer (`toonTablesBinding`), the profiles the toon pixels' lights are shaped by. */
  toonTables: GPUBuffer
  lightPattern: GPUTextureView
  lightProfile?: LightProfileResources
  /** Whether the rectangle lights' pictures are read (`sampledLightsTexturedRectLights`); else a rectangle is plain. */
  texturedRects: boolean
  /** The blue noise (`gpu/noise/blueNoiseTextures.ts`). */
  noise: GPUTextureView
  /** The surfaces' motion vectors of the image (`viewProbeVectors`), none where the stage measured none: the surfaces are taken as still. */
  vectors?: GPUTextureView
  /** The tiles the nearest translucent layer lights (the front pass's marks and their list): only these are classified; none, every tile of the view is. */
  frontTiles?: FrontTiles
  /** The view-projection (no jitter) of the image before, zeros for none. */
  previousViewProjection: ArrayLike<number>
  /** The reflection group (`reflectionGroup`): the depth pyramid the screen trace marches and the view it reads; none, no screen trace. */
  reflection?: GPUBindGroup
  /** The world field's reads (`surfaceHitReads`): the software trace marches it; none, no software trace. */
  field?: GlobalFieldRead
  /** The texture the spatial filter writes the debug views' values into (`spatialDebugWgsl.ts`), 2 texels a pixel each way; none, the filter is the plain one. */
  debugPixels?: GPUTextureView
  /** What the light complexity view asks of this image (`debug/complexity/`): the pixel to replay and where the list and the cost of every pixel go; none, nothing. */
  complexity?: ComplexityRequest
  /** The ratio of each light's power since the image before, as words (`lightPower.ts`). */
  power: GPUBuffer
  /** The strands' voxels where the view holds hair and `sampledLightsHairVoxelTraces` holds: the surfaces' rays the distance field traces are also marched through them; none, no hair is traced. */
  hairVoxels?: { set: HairVoxelSet; settings: HairVoxelSettings }
  /** The number of the image among the view's own frames (`run.viewFrames`): the guide of the image before is history only if this is the very next one. */
  image: number
  /** The shadows are classic shadow maps (`shadowVirtualEnable` off). */
  classicShadows: boolean
  /** The shadow maps' data this image (`DirectLightResources.pagedShadow`): the maps' trace of the samples reads it; none, no map trace. */
  pagedShadow?: {
    pageTable: GPUBuffer
    projectionData: GPUBuffer
    uniforms: GPUBuffer
    pool: GPUBuffer
    view: GPUBuffer
  }
  /** The frame's key, which the sampling's programs are cut by. */
  key: ContractKey
  /** Whether a pixel of several closures is lit as one closure picked at random (`stochasticClosureLighting`), not as all of them summed. */
  stochasticClosures: boolean
  settings: SampledLightsSettings
  /** What the pass lights: the surfaces, or the nearest translucent layer (the hair strands: `SampledInput`). */
  input: SampledInput
  width: number
  height: number
  /** The image's frame index, which the draw's noise and the downsample's jitter follow. */
  frame: number
  /** The lights the buffer holds (the guide keeps a ratio of each). */
  lightCount: number
  /** The lights that live in it (the store's and the simple lights' counts): the tail of `lightCount` holds none, and the history of the guide is copied for these alone. */
  liveLights: number
  /** The frame gate a kernel swapped in tells its landing (`imageReady`). */
  gate: LandingGate
}

/** What the first lot of passes leaves for the next: the samples and their rays, the guide this image wrote, and the sizes. */
export interface SampledSamples {
  geometry: SampledGeometry
  samples: GPUTextureView
  rays: GPUTextureView
  tileBitmask: GPUTextureView
  /** The tiles of the downsampled view by mode, their count of each and the arguments of the dispatches over them. */
  downAllocator: GPUBuffer
  downData: GPUBuffer
  downArgs: GPUBuffer
  guide: GPUBuffer
  params: GPUBuffer
  /** The pixels' resolved light, demodulated: the diffuse (its alpha the shading confidence) and the specular (`shadingWgsl.ts`). */
  resolvedDiffuse: GPUTextureView
  resolvedSpecular: GPUTextureView
  /** The temporal filter's output of this image (the confidence in the alpha of the light): what the spatial filter reads. */
  filtered: {
    diffuse: GPUTextureView
    specular: GPUTextureView
    moments: GPUTextureView
    frames: GPUTextureView
  }
  /** The light the spatial filter leaves, demodulation put back: what the lit image adds for the sampled lights. */
  composite: GPUTextureView
  /** What the debug views read of the image (`debug/`): the counts of the rays each trace method got and of the tiles by mode, and the tiles' lists. */
  debug: {
    compactCount: GPUBuffer
    allocator: GPUBuffer
    data: GPUBuffer
    downAllocator: GPUBuffer
    downData: GPUBuffer
  }
}

const texture = (
  device: GPUDevice,
  label: string,
  size: readonly [number, number],
  format: GPUTextureFormat = 'r32uint',
) =>
  device.createTexture({
    label,
    size: [Math.max(1, size[0]), Math.max(1, size[1])],
    format,
    usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
  })

const resolvedTexture = (device: GPUDevice, label: string, size: readonly [number, number]) =>
  texture(device, label, size, 'rgba16float')

/** The temporal filter's history: the diffuse and specular light (the confidence in the alpha), the moments, and the frames with the depth; two sets, taking turns. */
const historySet = (device: GPUDevice, size: readonly [number, number], at: number) => {
  const make = (label: string, format: GPUTextureFormat) =>
    texture(device, `Trillion3D sampled ${label} ${at}`, size, format)
  const textures = {
    diffuse: make('filtered diffuse', 'rgba16float'),
    specular: make('filtered specular', 'rgba16float'),
    moments: make('moments', 'rgba16float'),
    frames: make('frames', 'rg32uint'),
  }
  const exposure = device.createBuffer({
    label: `Trillion3D sampled exposure ${at}`,
    size: 16,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
  return {
    ...textures,
    views: {
      diffuse: textures.diffuse.createView(),
      specular: textures.specular.createView(),
      moments: textures.moments.createView(),
      frames: textures.frames.createView(),
    },
    exposure,
    /** Each texture and the exposure handed to `give` (`Resources.release`). */
    release(give: (held: GPUTexture | GPUBuffer) => void) {
      give(textures.diffuse)
      give(textures.specular)
      give(textures.moments)
      give(textures.frames)
      give(exposure)
    },
  }
}

const storageBuffer = (device: GPUDevice, label: string, bytes: number, extra = 0) =>
  device.createBuffer({
    label,
    size: Math.max(16, bytes),
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | extra,
  })

/** The resources of one size of image: the tiles' bits, the lists by mode of the view's tiles and of the downsampled view's, the samples. */
function makeResources(device: GPUDevice, g: SampledGeometry, lights: number) {
  const modes = SAMPLED_TILE_MODES
  const guideBytes = guideWords(g, lights) * 4
  const bitmask = texture(device, 'Trillion3D sampled tile bits', g.tiles)
  const samples = texture(device, 'Trillion3D light samples', g.sampleView)
  const rays = texture(device, 'Trillion3D light sample rays', g.sampleView)
  const resolvedDiffuse = resolvedTexture(device, 'Trillion3D sampled diffuse', g.view)
  const resolvedSpecular = resolvedTexture(device, 'Trillion3D sampled specular', g.view)
  const composite = resolvedTexture(device, 'Trillion3D sampled composite', g.view)
  const resources = {
    geometry: g,
    lights,
    bitmask,
    bitmaskView: bitmask.createView(),
    samples,
    samplesView: samples.createView(),
    rays,
    raysView: rays.createView(),
    resolvedDiffuse,
    resolvedDiffuseView: resolvedDiffuse.createView(),
    resolvedSpecular,
    resolvedSpecularView: resolvedSpecular.createView(),
    composite,
    compositeView: composite.createView(),
    histories: [historySet(device, g.view, 0), historySet(device, g.view, 1)] as const,
    allocator: storageBuffer(
      device,
      'Trillion3D sampled tiles count',
      modes * 4,
      GPUBufferUsage.COPY_SRC,
    ),
    data: storageBuffer(device, 'Trillion3D sampled tiles', tileListWords(g) * 4),
    args: storageBuffer(
      device,
      'Trillion3D sampled tiles args',
      tileArgsBytes(),
      GPUBufferUsage.INDIRECT,
    ),
    downAllocator: storageBuffer(
      device,
      'Trillion3D sampled down tiles count',
      modes * 4,
      GPUBufferUsage.COPY_SRC,
    ),
    downData: storageBuffer(device, 'Trillion3D sampled down tiles', tileListWords(g) * 4),
    downArgs: storageBuffer(
      device,
      'Trillion3D sampled down tiles args',
      tileArgsBytes(),
      GPUBufferUsage.INDIRECT,
    ),
    compactData: storageBuffer(
      device,
      'Trillion3D sampled trace list',
      g.sampleView[0] * g.sampleView[1] * 12,
    ),
    compactCount: storageBuffer(
      device,
      'Trillion3D sampled trace count',
      16,
      GPUBufferUsage.COPY_SRC,
    ),
    compactArgs: storageBuffer(
      device,
      'Trillion3D sampled trace args',
      48,
      GPUBufferUsage.INDIRECT,
    ),
    hashRaw: storageBuffer(device, 'Trillion3D sampled raw hash', guideWords(g, 0) * 4),
    guides: [
      storageBuffer(device, 'Trillion3D sampled guide 0', guideBytes),
      storageBuffer(device, 'Trillion3D sampled guide 1', guideBytes),
    ] as const,
    params: device.createBuffer({
      label: 'Trillion3D sampled params',
      size: SAMPLED_PARAMS_WORDS * 4,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    }),
    /** Every texture and buffer the resources hold, each handed to `give` (the retire list, where an
     *  image still being encoded may name it), so the device's books count each one given back. */
    release(give: (held: GPUTexture | GPUBuffer) => void) {
      give(bitmask)
      give(samples)
      give(rays)
      give(resolvedDiffuse)
      give(resolvedSpecular)
      give(composite)
      give(resources.allocator)
      give(resources.data)
      give(resources.args)
      give(resources.downAllocator)
      give(resources.downData)
      give(resources.downArgs)
      give(resources.compactData)
      give(resources.compactCount)
      give(resources.compactArgs)
      give(resources.hashRaw)
      give(resources.guides[0])
      give(resources.guides[1])
      resources.histories[0].release(give)
      resources.histories[1].release(give)
      give(resources.params)
    },
  }
  return resources
}
type Resources = ReturnType<typeof makeResources>

/** The layout entries of the colours and the emissive and occlusion layer, then the geometry's. */
const shadedLayoutEntries = () => [
  computeTextureEntry(D.colours, 'unfilterable-float', '2d-array'),
  computeTextureEntry(D.emissiveAo, 'unfilterable-float', '2d'),
  ...geometryLayoutEntries(),
]

/** The layout entries of the samples and rays textures the traces read and write in place, then the compacted rays they read. */
const traceTailLayoutEntries = () => [
  computeStorageTextureEntry(B.samples, 'r32uint', 'read-write'),
  computeStorageTextureEntry(B.rays, 'r32uint', 'read-write'),
  computeBufferEntry(B.compactData, 'read-only-storage'),
  computeBufferEntry(B.compactCount, 'read-only-storage'),
]

/** The layouts of the tiles' classification and of the lists it makes. */
function tileLayouts(layout: (entries: GPUBindGroupLayoutEntry[]) => GPUBindGroupLayout) {
  const pixel = [...geometryLayoutEntries(), computeBufferEntry(D.tiles, 'read-only-storage')]
  return {
    bitmask: layout([...pixel, computeStorageTextureEntry(B.tileBitmask, 'r32uint', 'write-only')]),
    // The bits of the listed tiles of the layer: the same, and the count and the list read.
    bitmaskListed: layout([
      ...pixel,
      computeStorageTextureEntry(B.tileBitmask, 'r32uint', 'write-only'),
      computeBufferEntry(B.tileAllocator, 'read-only-storage'),
      computeBufferEntry(B.tileData, 'read-only-storage'),
    ]),
    // The list's build: the front pass's marks, the bits cleared, the count and the list.
    frontList: layout([
      computeBufferEntry(B.params, 'uniform'),
      computeStorageTextureEntry(B.frontMask, 'r32uint', 'read-only'),
      computeStorageTextureEntry(B.tileBitmask, 'r32uint', 'write-only'),
      computeBufferEntry(B.tileAllocator, 'storage'),
      computeBufferEntry(B.tileData, 'storage'),
    ]),
    lists: layout([
      computeBufferEntry(B.params, 'uniform'),
      computeTextureEntry(B.tileBitmask, 'uint'),
      computeBufferEntry(B.tileAllocator, 'storage'),
      computeBufferEntry(B.tileData, 'storage'),
    ]),
    args: layout([
      computeBufferEntry(B.tileAllocator, 'read-only-storage'),
      computeBufferEntry(B.tileArgs, 'storage'),
    ]),
    hash: layout([
      computeBufferEntry(B.params, 'uniform'),
      computeTextureEntry(B.samples, 'uint'),
      computeBufferEntry(B.hashRaw, 'storage'),
    ]),
    filterHash: layout([
      computeBufferEntry(B.params, 'uniform'),
      computeBufferEntry(B.hashRaw, 'read-only-storage'),
      computeBufferEntry(B.guideCurrent, 'storage'),
    ]),
    compactArgs: layout([
      computeBufferEntry(B.compactCount, 'read-only-storage'),
      computeBufferEntry(B.compactArgs, 'storage'),
    ]),
    clearResolved: layout([
      computeBufferEntry(B.params, 'uniform'),
      computeBufferEntry(B.tileAllocator, 'read-only-storage'),
      computeBufferEntry(B.tileData, 'read-only-storage'),
      computeStorageTextureEntry(B.resolvedDiffuse, 'rgba16float', 'write-only'),
      computeStorageTextureEntry(B.resolvedSpecular, 'rgba16float', 'write-only'),
    ]),
    clear: layout([
      computeBufferEntry(B.params, 'uniform'),
      computeBufferEntry(B.downAllocator, 'read-only-storage'),
      computeBufferEntry(B.downData, 'read-only-storage'),
      computeStorageTextureEntry(B.samples, 'r32uint', 'write-only'),
      computeStorageTextureEntry(B.rays, 'r32uint', 'write-only'),
    ]),
  }
}

/** The layouts of the rays' compaction and of the traces; `filterableMip` is whether the software trace reads the field's coarse mip through
 *  the hardware's filter (`softwareTraceWgsl`). */
function traceLayouts(
  layout: (entries: GPUBindGroupLayoutEntry[]) => GPUBindGroupLayout,
  filterableMip: boolean,
) {
  return {
    trace: layout([
      computeTextureEntry(D.colours, 'unfilterable-float', '2d-array'),
      computeTextureEntry(D.words, 'uint', '2d-array'),
      // The lights its rays go toward, and whose channels the surface a ray meets must share.
      computeBufferEntry(D.lights, 'read-only-storage'),
      computeBufferEntry(B.params, 'uniform'),
      // The blue noise the pick of a pixel's closure reads, where the view's pixels hold several.
      computeTextureEntry(B.blue, 'unfilterable-float'),
      ...traceTailLayoutEntries(),
    ]),
    compact: layout([
      computeBufferEntry(B.params, 'uniform'),
      computeStorageTextureEntry(B.rays, 'r32uint', 'read-write'),
      computeStorageTextureEntry(B.samples, 'r32uint', 'read-write'),
      computeBufferEntry(D.lights, 'read-only-storage'),
      computeBufferEntry(B.compactData, 'storage'),
      computeBufferEntry(B.compactCount, 'storage'),
    ]),
    software: layout([
      computeBufferEntry(D.lights, 'read-only-storage'),
      computeBufferEntry(B.params, 'uniform'),
      ...traceTailLayoutEntries(),
      ...globalReadLayoutEntries(SOFTWARE_FIELD_BINDING, filterableMip),
    ]),
    hairTrace: layout([
      computeBufferEntry(D.lights, 'read-only-storage'),
      computeBufferEntry(0, 'uniform'),
      computeBufferEntry(1, 'read-only-storage'),
      computeBufferEntry(2, 'read-only-storage'),
      computeBufferEntry(3, 'read-only-storage'),
      computeBufferEntry(B.params, 'uniform'),
      computeBufferEntry(HAIR_SURFACE_TRACE_SETTINGS, 'uniform'),
      ...traceTailLayoutEntries(),
    ]),
    pagedShadow: layout([
      computeTextureEntry(D.colours, 'unfilterable-float', '2d-array'),
      // The closures' coverages, read by the pick of a pixel's closure where the view's pixels hold several.
      computeTextureEntry(D.words, 'uint', '2d-array'),
      computeBufferEntry(D.lights, 'read-only-storage'),
      computeBufferEntry(PAGED_SHADOW_TRACE_BINDING.uniforms, 'uniform'),
      computeBufferEntry(PAGED_SHADOW_TRACE_BINDING.pageTable, 'read-only-storage'),
      computeBufferEntry(PAGED_SHADOW_TRACE_BINDING.projectionData, 'read-only-storage'),
      computeBufferEntry(PAGED_SHADOW_TRACE_BINDING.pool, 'read-only-storage'),
      computeBufferEntry(PAGED_SHADOW_TRACE_BINDING.view, 'uniform'),
      computeTextureEntry(PAGED_SHADOW_TRACE_BINDING.noise, 'unfilterable-float'),
      computeBufferEntry(B.params, 'uniform'),
      ...traceTailLayoutEntries(),
    ]),
  }
}

/** The layouts of the temporal and spatial denoisers. */
function denoiseLayouts(layout: (entries: GPUBindGroupLayoutEntry[]) => GPUBindGroupLayout) {
  const spatial = [
    ...shadedLayoutEntries(),
    lightPatternLayoutEntry(D.lightPatternAtlas),
    computeBufferEntry(B.params, 'uniform'),
    computeTextureEntry(B.resolvedDiffuse, 'unfilterable-float'),
    computeTextureEntry(B.filteredDiffuse, 'unfilterable-float'),
    computeTextureEntry(B.filteredSpecular, 'unfilterable-float'),
    computeTextureEntry(B.filteredMoments, 'unfilterable-float'),
    computeTextureEntry(B.filteredFrames, 'uint'),
    computeTextureEntry(B.blue, 'unfilterable-float'),
    computeStorageTextureEntry(B.composite, 'rgba16float', 'write-only'),
    { ...SUBSURFACE_TARGET.layoutEntry(), visibility: COMPUTE },
    { ...PHYSICAL_LOBES_TARGET.layoutEntry(), visibility: COMPUTE },
  ]
  return {
    spatial: layout(spatial),
    spatialDebug: layout([
      ...spatial,
      computeStorageTextureEntry(B.debugPixels, 'rgba32float', 'write-only'),
    ]),
    temporal: layout([
      computeTextureEntry(D.colours, 'unfilterable-float', '2d-array'),
      computeTextureEntry(D.words, 'uint', '2d-array'),
      computeBufferEntry(B.params, 'uniform'),
      computeTextureEntry(B.resolvedDiffuse, 'unfilterable-float'),
      computeTextureEntry(B.resolvedSpecular, 'unfilterable-float'),
      computeTextureEntry(B.historyDiffuse, 'float'),
      computeTextureEntry(B.historySpecular, 'float'),
      computeTextureEntry(B.historyMoments, 'unfilterable-float'),
      computeTextureEntry(B.historyFrames, 'uint'),
      computeStorageTextureEntry(B.filteredDiffuse, 'rgba16float', 'write-only'),
      computeStorageTextureEntry(B.filteredSpecular, 'rgba16float', 'write-only'),
      computeStorageTextureEntry(B.filteredMoments, 'rgba16float', 'write-only'),
      computeStorageTextureEntry(B.filteredFrames, 'rg32uint', 'write-only'),
      computeSamplerEntry(B.historySampler, 'filtering'),
      computeBufferEntry(B.exposureBefore, 'read-only-storage'),
      computeBufferEntry(B.exposureNow, 'storage'),
      computeTextureEntry(B.vectors, 'uint'),
    ]),
  }
}

/** The layouts of the kernels, by what they read. */
function makeLayouts(device: GPUDevice) {
  const layout = (entries: GPUBindGroupLayoutEntry[]) => device.createBindGroupLayout({ entries })
  return {
    ...tileLayouts(layout),
    ...traceLayouts(layout, hasFloat32Filterable(device.features)),
    ...denoiseLayouts(layout),
  }
}

/** The layout entries every kernel that weighs the lights of a pixel starts with: the pixel's layers, the lights, the light grid, the suns' ranks, the light patterns, the light profiles where
 *  the scene has some, and the uniform. */
function weighingLayoutEntries(key: ContractKey): GPUBindGroupLayoutEntry[] {
  return [
    ...shadedLayoutEntries(),
    computeBufferEntry(D.tiles, 'read-only-storage'),
    computeBufferEntry(D.sunRanks, 'read-only-storage'),
    computeBufferEntry(D.toonTables, 'read-only-storage'),
    lightPatternLayoutEntry(D.lightPatternAtlas),
    ...(key.profileless
      ? []
      : lightProfileLayoutEntries({
          atlas: D.lightProfileAtlas,
          sampler: D.lightProfileSampler,
          rectAtlas: D.rectAtlas,
          rectSampler: D.rectAtlasSampler,
        })),
    computeBufferEntry(B.params, 'uniform'),
  ]
}

/** The entries the sampling reads of the last image's guide: the guide, the blue noise and the surfaces' vectors. */
const guideLayoutEntries = (): GPUBindGroupLayoutEntry[] => [
  computeBufferEntry(B.guideHistory, 'read-only-storage'),
  computeTextureEntry(B.blue, 'unfilterable-float'),
  computeTextureEntry(B.vectors, 'uint'),
]

/** The thin and lobe targets a class reads, as read-only entries. */
function classTargetLayoutEntries(tileClass: TileClass): GPUBindGroupLayoutEntry[] {
  const cut = CLASS_CUTS[tileClass]
  const readOnlyTarget = (entry: GPUBindGroupLayoutEntry) => ({ ...entry, visibility: COMPUTE })
  return [
    ...(cut.thin ? [readOnlyTarget(SUBSURFACE_TARGET.layoutEntry())] : []),
    ...(cut.lobes ? [readOnlyTarget(PHYSICAL_LOBES_TARGET.layoutEntry())] : []),
  ]
}

/** The layout of the sampling of a class, under a key: the weighing's entries, the draw's lists and
 *  outputs and the guide, or the shading's lists, samples and resolve, then the thin and lobe targets the class reads. */
function samplingLayout(
  device: GPUDevice,
  key: ContractKey,
  tileClass: TileClass,
  shading = false,
) {
  return device.createBindGroupLayout({
    entries: [
      ...weighingLayoutEntries(key),
      ...(shading
        ? [
            // The view's lists of tiles by mode, the samples as they were left, and what the shading resolves.
            computeBufferEntry(B.tileAllocator, 'read-only-storage'),
            computeBufferEntry(B.tileData, 'read-only-storage'),
            computeTextureEntry(B.samples, 'uint'),
            computeStorageTextureEntry(B.resolvedDiffuse, 'rgba16float', 'write-only'),
            computeStorageTextureEntry(B.resolvedSpecular, 'rgba16float', 'write-only'),
            computeTextureEntry(B.blue, 'unfilterable-float'),
          ]
        : [
            computeBufferEntry(B.downAllocator, 'read-only-storage'),
            computeBufferEntry(B.downData, 'read-only-storage'),
            computeStorageTextureEntry(B.samples, 'r32uint', 'write-only'),
            computeStorageTextureEntry(B.rays, 'r32uint', 'write-only'),
            ...guideLayoutEntries(),
          ]),
      ...classTargetLayoutEntries(tileClass),
    ],
  })
}

/** The modes whose tiles a class samples, and the class and variant that sample them: modes of the textured rectangle variants run the
 *  code of the rectangle's (the engine has no light textured by an image). */
const SAMPLING_MODES: readonly { mode: number; tileClass: TileClass; rect: boolean }[] = [
  { mode: SAMPLED_TILE.simple, tileClass: TILE_CLASS.simple, rect: false },
  { mode: SAMPLED_TILE.simpleRect, tileClass: TILE_CLASS.simple, rect: true },
  { mode: SAMPLED_TILE.simpleRectTextured, tileClass: TILE_CLASS.simple, rect: true },
  { mode: SAMPLED_TILE.single, tileClass: TILE_CLASS.single, rect: false },
  { mode: SAMPLED_TILE.singleRect, tileClass: TILE_CLASS.single, rect: true },
  { mode: SAMPLED_TILE.singleRectTextured, tileClass: TILE_CLASS.single, rect: true },
  { mode: SAMPLED_TILE.complex, tileClass: TILE_CLASS.complex, rect: false },
  { mode: SAMPLED_TILE.complexRect, tileClass: TILE_CLASS.complex, rect: true },
  { mode: SAMPLED_TILE.complexRectTextured, tileClass: TILE_CLASS.complex, rect: true },
]

type Stage = PreparedPipeline<GPUComputePipeline>

/** The pipelines of the tiles' classification, of the compaction of the rays and of the clearing of the samples. */
function createTileStages(device: GPUDevice, layouts: Layouts, stage: StageMaker, front: boolean) {
  const listsModule = device.createShaderModule({
    label: 'Trillion3D sampled tiles',
    code: tileListsWgsl(),
  })
  const compactModule = device.createShaderModule({
    label: 'Trillion3D sampled compact',
    code: compactWgsl(),
  })
  const compactArgsModule = device.createShaderModule({
    label: 'Trillion3D sampled compact args',
    code: compactArgsWgsl(),
  })
  return {
    // The nearest translucent layer's: the list of the tiles its pass marked, the arguments over it and the bits of those tiles alone.
    frontTiles: front
      ? {
          list: stage(
            layouts.frontList,
            device.createShaderModule({
              label: 'Trillion3D sampled front tiles',
              code: frontTileListWgsl(),
            }),
            FRONT_TILE_LIST_ENTRY,
            'Trillion3D sampled front tiles',
          ),
          args: stage(
            layouts.args,
            device.createShaderModule({
              label: 'Trillion3D sampled front tiles args',
              code: frontTileArgsWgsl(),
            }),
            FRONT_TILE_ARGS_ENTRY,
            'Trillion3D sampled front tiles args',
          ),
          bitmask: stage(
            layouts.bitmaskListed,
            device.createShaderModule({
              label: 'Trillion3D sampled front tile bits',
              code: tileBitmaskWgsl(true),
            }),
            TILE_BITMASK_ENTRY,
            'Trillion3D sampled front tile bits',
          ),
        }
      : undefined,
    fixed: {
      bitmask: stage(
        layouts.bitmask,
        device.createShaderModule({
          label: 'Trillion3D sampled tile bits',
          code: tileBitmaskWgsl(),
        }),
        TILE_BITMASK_ENTRY,
        'Trillion3D sampled tile bits',
      ),
      listView: stage(layouts.lists, listsModule, TILE_LISTS_ENTRY, 'Trillion3D sampled tiles', {
        DOWNSAMPLED: 0,
      }),
      listDown: stage(
        layouts.lists,
        listsModule,
        TILE_LISTS_ENTRY,
        'Trillion3D sampled down tiles',
        { DOWNSAMPLED: 1 },
      ),
      args: stage(
        layouts.args,
        device.createShaderModule({ label: 'Trillion3D sampled tiles args', code: tileArgsWgsl() }),
        TILE_ARGS_ENTRY,
        'Trillion3D sampled tiles args',
      ),
      hash: stage(
        layouts.hash,
        device.createShaderModule({ label: 'Trillion3D sampled hash', code: hashWgsl() }),
        HASH_ENTRY,
        'Trillion3D sampled hash',
      ),
      filterHash: stage(
        layouts.filterHash,
        device.createShaderModule({
          label: 'Trillion3D sampled hash filter',
          code: filterHashWgsl(),
        }),
        FILTER_HASH_ENTRY,
        'Trillion3D sampled hash filter',
      ),
    },
    compacts: [0, 1, 2].map((slot) => ({
      list: stage(layouts.compact, compactModule, COMPACT_ENTRY, 'Trillion3D sampled compact', {
        MODE: slot,
      }),
      args: stage(
        layouts.compactArgs,
        compactArgsModule,
        COMPACT_ARGS_ENTRY,
        'Trillion3D sampled compact args',
        { SLOT: slot },
      ),
    })),
    clearResolved: stage(
      layouts.clearResolved,
      device.createShaderModule({
        label: 'Trillion3D sampled clear resolved',
        code: clearResolvedWgsl(),
      }),
      CLEAR_RESOLVED_ENTRY,
      'Trillion3D sampled clear resolved',
      { TILE_MODE: SAMPLED_TILE.empty },
    ),
    clears: stage(
      layouts.clear,
      device.createShaderModule({ label: 'Trillion3D sampled clear', code: clearSamplesWgsl() }),
      CLEAR_ENTRY,
      'Trillion3D sampled clear',
      { TILE_MODE: SAMPLED_TILE.empty },
    ),
  }
}

/** The pipelines of the rays' traces: the screen's, the maps' (virtual and classic), the distance field's and, made at the first image that has hair to trace, the strands' voxels'. */
function createTraceStages(
  device: GPUDevice,
  failed: (error: unknown) => void,
  layouts: Layouts,
  stage: StageMaker,
) {
  const traceStage = startedComputeStage(
    device,
    [layouts.trace, reflectionLayout(device)],
    screenTraceWgsl(),
    SCREEN_TRACE_ENTRY,
    'Trillion3D sampled screen trace',
    failed,
  )
  // The trace through the maps reads them as the virtual maps, or, with the classic shadow maps, by the classic filter.
  const pagedShadowStages = [false, true].map((classic) =>
    startedComputeStage(
      device,
      [layouts.pagedShadow, reflectionLayout(device)],
      pagedShadowTraceSamplesWgsl(classic),
      PAGED_SHADOW_TRACE_ENTRY,
      'Trillion3D sampled map trace',
      failed,
    ),
  )
  // The traces of a view whose pixels hold several closures, compiled at the first image that has one: their rays leave the normal of the closure the pixel is lit as.
  const traceClosures = lazily(() =>
    startedComputeStage(
      device,
      [layouts.trace, reflectionLayout(device)],
      screenTraceWgsl(true),
      SCREEN_TRACE_ENTRY,
      'Trillion3D sampled screen trace, several closures',
      failed,
    ),
  )
  const pagedShadowClosures = [false, true].map((classic) =>
    lazily(() =>
      startedComputeStage(
        device,
        [layouts.pagedShadow, reflectionLayout(device)],
        pagedShadowTraceSamplesWgsl(classic, true),
        PAGED_SHADOW_TRACE_ENTRY,
        'Trillion3D sampled map trace, several closures',
        failed,
      ),
    ),
  )
  const softwareStage = startedComputeStage(
    device,
    [layouts.software, reflectionLayout(device)],
    softwareTraceWgsl(hasFloat32Filterable(device.features)),
    SOFTWARE_TRACE_ENTRY,
    'Trillion3D sampled software trace',
    failed,
  )
  // The strands' voxels march of the surfaces' rays (`hairSurfaceTraceWgsl.ts`), its pipeline made at the first image that has hair to trace.
  let hairTraceStage: Stage | undefined
  const hairTrace = () =>
    (hairTraceStage ??= stage(
      layouts.hairTrace,
      device.createShaderModule({
        label: 'Trillion3D sampled hair voxel trace',
        code: hairSurfaceTraceWgsl(),
      }),
      HAIR_SURFACE_TRACE_ENTRY,
      'Trillion3D sampled hair voxel trace',
    ))
  const hairTraceSettings = device.createBuffer({
    label: 'Trillion3D sampled hair voxel trace settings',
    size: 16,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  return {
    traceStage,
    traceClosures,
    pagedShadowStages,
    pagedShadowClosures,
    softwareStage,
    hairTrace,
    hairTraceSettings,
    /** The strands' march's settings, written at each image that marches them. */
    hairTraceWords: new Float32Array(4),
  }
}

/** The pipelines of the temporal and spatial filters, and the sampler the temporal one reads the history by. */
function createFilterStages(device: GPUDevice, failed: (error: unknown) => void, layouts: Layouts) {
  return {
    temporalStage: startedComputeStage(
      device,
      [layouts.temporal, reflectionLayout(device)],
      temporalWgsl(),
      TEMPORAL_ENTRY,
      'Trillion3D sampled temporal filter',
      failed,
    ),
    spatialStage: startedComputeStage(
      device,
      [layouts.spatial],
      spatialWgsl(),
      SPATIAL_ENTRY,
      'Trillion3D sampled spatial filter',
      failed,
    ),
    historySampler: device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
      addressModeU: 'clamp-to-edge',
      addressModeV: 'clamp-to-edge',
    }),
  }
}

/** The copy of the layer's light to where the blend reads it (`frontLightWgsl.ts`): a pipeline under each mark, and the layout of the group (a view's own) it binds. */
function createFrontLight(device: GPUDevice, stage: StageMaker) {
  const layout = device.createBindGroupLayout({
    entries: [
      computeTextureEntry(FRONT_LIGHT_BINDINGS.composite, 'unfilterable-float'),
      computeTextureEntry(FRONT_LIGHT_BINDINGS.words, 'uint', '2d-array'),
      computeStorageTextureEntry(FRONT_LIGHT_BINDINGS.traced, FRONT_TRACED_FORMAT, 'write-only'),
    ],
  })
  const module = device.createShaderModule({
    label: 'Trillion3D sampled front light',
    code: frontLightWgsl(),
  })
  const stages = new Map<number, Stage>()
  /** The pipeline that copies the layer's light under the mark (`FRONT_MARK`) its fragments read the layer by. */
  const stageOf = (mark: number) => {
    let made = stages.get(mark)
    if (!made)
      stages.set(
        mark,
        (made = stage(layout, module, FRONT_LIGHT_ENTRY, 'Trillion3D sampled front light', {
          MARK: mark,
        })),
      )
    return made
  }
  return {
    layout,
    /**
     * Copies the light the sampled lighting left for the nearest translucent layer (`composite`, the image's) into the second half of the front's traced radiance `traced` (twice
     * the view tall), the layer's `words` marking where it holds a surface (`frontLightWgsl.ts`). False while the kernel compiles: swapped in meanwhile (`programSwapped`), asked
     * for the session's first image, which waits for it, started after it, no frame held — the blend's fragments walking the layer's lights, as the image's view says no light was
     * packed (`BlendView.frontLit`) —, a page's read waiting for it and its landing telling `gate`.
     */
    pack(
      group: ReturnType<typeof createPassGroup>,
      encoder: GPUCommandEncoder,
      composite: GPUTextureView,
      words: GPUTextureView,
      traced: GPUTextureView,
      size: readonly [number, number],
      gate: LandingGate,
      mark: number = FRONT_MARK.lit,
    ) {
      const kernel = stageOf(mark)
      const made = swappedPipeline(device, kernel, gate)
      if (!made) return false
      const bound = group.get([composite, words, traced], () => [
        { binding: FRONT_LIGHT_BINDINGS.composite, resource: composite },
        { binding: FRONT_LIGHT_BINDINGS.words, resource: words },
        { binding: FRONT_LIGHT_BINDINGS.traced, resource: traced },
      ])
      const pass = encoder.beginComputePass(PASS)
      pass.setPipeline(made)
      pass.setBindGroup(0, bound)
      pass.dispatchWorkgroups(ceilDiv(size[0], SAMPLED_GROUP), ceilDiv(size[1], SAMPLED_GROUP))
      pass.end()
      return true
    },
  }
}

/** The bind groups of every pass, kept while what they name holds. */
function createGroups(device: GPUDevice, layouts: Layouts) {
  return {
    bitmask: createPassGroup(device, layouts.bitmask),
    bitmaskListed: createPassGroup(device, layouts.bitmaskListed),
    frontList: createPassGroup(device, layouts.frontList),
    frontArgs: createPassGroup(device, layouts.args),
    listView: createPassGroup(device, layouts.lists),
    listDown: createPassGroup(device, layouts.lists),
    argsView: createPassGroup(device, layouts.args),
    argsDown: createPassGroup(device, layouts.args),
    hash: createPassGroup(device, layouts.hash),
    filterHash: createPassGroup(device, layouts.filterHash),
    clear: createPassGroup(device, layouts.clear),
    clearResolved: createPassGroup(device, layouts.clearResolved),
    trace: createPassGroup(device, layouts.trace),
    compact: createPassGroup(device, layouts.compact),
    compactArgs: [0, 1, 2].map(() => createPassGroup(device, layouts.compactArgs)),
    software: createPassGroup(device, layouts.software),
    hairTrace: createPassGroup(device, layouts.hairTrace),
    pagedShadow: createPassGroup(device, layouts.pagedShadow),
    temporal: createPassGroup(device, layouts.temporal),
    spatial: createPassGroup(device, layouts.spatial),
    spatialDebug: createPassGroup(device, layouts.spatialDebug),
  }
}

/** The number a family is found by: the key's width and cuts (`cutsIn`) — the toon data left out, the
 *  sampling ramping light by light under either key — and whether the rectangles are textured: what
 *  its label says, compared as a number. */
const familyIdOf = (key: ContractKey, textured: boolean) =>
  (cutsIn(key) * 2 + (key.narrow ? 1 : 0)) * 2 + (textured ? 1 : 0)

/** The sampling's pipelines of a key, a stage a mode, and a group a class. */
interface SamplingFamily {
  id: number
  label: string
  stages: Map<number, Stage>
  shading: Map<number, Stage>
  layouts: Map<TileClass, GPUBindGroupLayout>
  shadingLayouts: Map<TileClass, GPUBindGroupLayout>
}

/**
 * The sampling's family of each label asked, made once and shared by the views (their groups over it follow the family itself, `samplingGroupsOf`): views asking different labels do not remake it.
 * A family no view asked for for `IDLE_KEEP_IMAGES` ticks of the kit (one a lit image, asking or not: `tick`) is let go with its pipelines and layouts, the next ask making it again; the count is
 * of images, so a hidden tab or a slow device frees nothing early, and a sampled lighting turned off frees its families.
 */
function createSamplingCache(device: GPUDevice, stage: StageMaker, front: boolean) {
  // By number (`familyIdOf`): a key is found again with no label written.
  const families = new Map<number, { family: SamplingFamily; askedAt: number }>()
  let ticks = 0
  // Made once: the walk of the families an image's tick makes nothing.
  const prune = (entry: { askedAt: number }, id: number) => {
    if (idleTooLong(ticks, entry.askedAt)) families.delete(id)
  }
  return {
    /** Counts one lit image (the caller counts an image once) and lets go of the families nobody asked for during `IDLE_KEEP_IMAGES` of them. */
    tick() {
      ticks++
      families.forEach(prune)
    },
    /** `held` is the family the asking view still holds: a pruned family it still reads is registered again, never rebuilt beside it. */
    samplingFor(key: ContractKey, textured: boolean, held?: SamplingFamily): SamplingFamily {
      const id = familyIdOf(key, textured)
      const made = families.get(id) ?? (held?.id === id ? { family: held, askedAt: 0 } : undefined)
      if (made) {
        made.askedAt = ticks
        if (families.get(id) !== made) families.set(id, made)
        return made.family
      }
      // The toon data is left out of the label: the sampling is ramped light by light under either key, its code and layouts the same.
      const label = `${variantLabel({ ...key, toonData: false })}${textured ? '' : ' plain rectangles'}`
      const classLayouts = new Map<TileClass, GPUBindGroupLayout>()
      const stages = new Map<number, Stage>()
      const shading = new Map<number, Stage>()
      const shadingLayouts = new Map<TileClass, GPUBindGroupLayout>()
      for (const { mode, tileClass, rect } of SAMPLING_MODES) {
        let shadingLayout = shadingLayouts.get(tileClass)
        if (!shadingLayout)
          shadingLayouts.set(
            tileClass,
            (shadingLayout = samplingLayout(device, key, tileClass, true)),
          )
        shading.set(
          mode,
          stage(
            shadingLayout,
            device.createShaderModule({
              label: 'Trillion3D sampled shading',
              code: wgslModule(shadingWgsl(key, tileClass, rect, textured)),
            }),
            SHADING_ENTRY,
            `Trillion3D sampled shading ${mode}`,
            { TILE_MODE: mode },
          ),
        )
        let layout = classLayouts.get(tileClass)
        if (!layout) classLayouts.set(tileClass, (layout = samplingLayout(device, key, tileClass)))
        const module = device.createShaderModule({
          label: 'Trillion3D sampled lights',
          code: wgslModule(samplingWgsl(key, tileClass, rect, front, textured)),
        })
        stages.set(
          mode,
          stage(layout, module, SAMPLE_ENTRY, `Trillion3D sampled lights ${mode}`, {
            TILE_MODE: mode,
          }),
        )
      }
      const family = { id, label, stages, shading, layouts: classLayouts, shadingLayouts }
      families.set(id, { family, askedAt: ticks })
      return family
    },
  }
}

type Layouts = ReturnType<typeof makeLayouts>
type StageMaker = (
  layout: GPUBindGroupLayout,
  module: GPUShaderModule,
  entry: string,
  label: string,
  constants?: Record<string, number>,
) => Stage

/** Everything a kit holds for a device: its pipelines, its groups, the sampling's family and what the last image left. */
interface Kit {
  device: GPUDevice
  stages: ReturnType<typeof createTileStages> &
    ReturnType<typeof createTraceStages> &
    ReturnType<typeof createFilterStages>
  layouts: Layouts
  /** The layout of the front light's group, a view's own group naming it. */
  frontLightLayout: GPUBindGroupLayout
  cache: ReturnType<typeof createSamplingCache>
  /** The spatial filter with the debug output (over several closures where the view's pixels hold them), compiled at the first image a view asks for it. */
  spatialDebug: (closures?: boolean) => Stage
  /** The spatial filter of a view whose pixels hold several closures, compiled at the first image that has one. */
  spatialClosures: () => Stage
  /** The light complexity view's replay and cost, made at the first image that asks. */
  complexity: () => ReturnType<typeof createLightComplexity>
  /** The stand-in for the motion vectors of an input that has none, made at the first image that needs it and retired with the kit. */
  noVectors?: { texture: GPUTexture; view: GPUTextureView }
}

/** The groups of the sampling and of the shading of a view, a pair per tile class, over the family they were made for. */
interface SamplingGroups {
  family: SamplingFamily
  sample: Map<TileClass, ReturnType<typeof createPassGroup>>
  shade: Map<TileClass, ReturnType<typeof createPassGroup>>
}

/** What a view keeps of its sampled lighting (held by the view's record, `release.ts`): the guide and the hash sets live in its resources, and the bind groups over them are its own (two views alternating would remake the groups of a shared one every image).
 *  What an image writes is written over in place: its geometry, the settings of its input, the uniform's words and image, what its samples phase left its traces phase, what the next passes read, and the passes' context with each group's names. */
export interface SampledKitState {
  groups: ReturnType<typeof createGroups>
  sampling?: SamplingGroups
  frontLight?: ReturnType<typeof createPassGroup>
  /** What the samples phase of this image left for its traces phase (none before a first image, `frame` -1 once let go). */
  held?: { r: Resources; current: GPUBuffer; history: GPUBuffer; frame: number }
  resources?: Resources
  turn: number
  lastImage: number
  /** What the resources were made for: the view's size, its downsample and samples along x and y, and the lights (`fitsResources`). */
  readonly madeFor: number[]
  /** The image's geometry, written at each image (`writeSampledGeometry`). */
  readonly geometry: SampledGeometryRecord
  /** The nearest translucent layer's settings, written from the view's at each image (`sampledSettingsOf`). */
  readonly frontSettings: WrittenSampledSettings
  /** The uniform's words and what the image gives it besides its geometry and settings, written at each image (`prepareImage`). */
  readonly paramWords: SampledParamsWords
  readonly image: SampledImage
  /** What the next passes read of the image, written at each image (`samplesOf`). */
  samples?: SampledSamples
  /** The passes' context, made at the first image (`contextOf`). */
  context?: EncodeContext
}

/** The view-projection of no image before, the record's own until an image writes one. */
const NO_PREVIOUS: readonly number[] = new Array<number>(16).fill(0)

/** The state of a view, made at its first image. */
const newState = (k: Kit): SampledKitState => ({
  groups: createGroups(k.device, k.layouts),
  turn: 0,
  lastImage: -2,
  madeFor: [-1, -1, -1, -1, -1, -1, -1],
  geometry: createSampledGeometry(),
  frontSettings: {} as WrittenSampledSettings,
  paramWords: sampledParamsWords(),
  image: {
    frame: 0,
    history: false,
    historyTiles: [0, 0],
    textured: false,
    previousViewProjection: NO_PREVIOUS,
    fastClear: false,
    soft: false,
    specularOnly: false,
    lightCount: 0,
    stochasticClosures: false,
  },
})

/** The view's groups over the family, made again (the old ones let go) when the family changed. It
 *  holds no closure: one capturing its arguments made the call's scope at each image, the groups
 *  standing or not. */
function samplingGroupsOf(k: Kit, state: SampledKitState, family: SamplingFamily): SamplingGroups {
  if (state.sampling?.family === family) return state.sampling
  releaseSamplingGroups(state)
  return (state.sampling = {
    family,
    sample: classGroupsOf(k.device, family.layouts),
    shade: classGroupsOf(k.device, family.shadingLayouts),
  })
}

/** A group a tile class over its layout of `layouts`. */
const classGroupsOf = (device: GPUDevice, layouts: Map<TileClass, GPUBindGroupLayout>) =>
  new Map([...layouts].map(([tileClass, layout]) => [tileClass, createPassGroup(device, layout)]))

function releaseSamplingGroups({ sampling }: SampledKitState) {
  sampling?.sample.forEach((group) => group.release())
  sampling?.shade.forEach((group) => group.release())
}

/** A group's names, written in place at each image, and its entries, made from the view's context
 *  when a group is to be made: nothing made an image once the group stands. */
interface Bound {
  readonly named: unknown[]
  readonly entries: () => GPUBindGroupEntry[]
}
const bound = (size: number, entries: () => GPUBindGroupEntry[]): Bound => ({
  named: Array.from({ length: size }),
  entries,
})

/** What the passes of an image share, one record a view written over at each image (`contextOf`): the pass, what the image reads, the kit's
 *  pipelines and groups, and each group's names and entries (`Bound`). */
interface EncodeContext {
  device: GPUDevice
  pass: GPUComputePassEncoder
  /** A kernel over its group dispatched on the image's pass: made with the record. */
  readonly run: (made: Stage, group: GPUBindGroup, x: number, y?: number) => void
  inputs: SampledLightsInputs
  key: ContractKey
  g: SampledGeometry
  r: Resources
  current: GPUBuffer
  history: GPUBuffer
  /** Whether the tiles' hashes are joined with their neighbours' (`hashFilterOn`): the hash pass then writes the raw hash, else the guide itself. */
  hashFilter: boolean
  /** The buffer the hash pass writes: the raw hash, or the guide. */
  hashTarget: GPUBuffer
  colours: GPUTextureView
  words: GPUTextureView
  /** The emission and occlusion's layer of the surfaces (`SampledSurface.views`, 2). */
  emissiveAo: GPUTextureView
  vectors: GPUTextureView
  family: SamplingFamily
  /** The view's groups over the family. */
  sampling: SamplingGroups
  mapTrace: boolean
  /** The spatial filter that writes the debug views' values, none while no view asks. */
  spatialDebug: Stage
  /** The spatial filter the image runs: the plain one, or the one of a view of several closures (`spatialWgsl`). */
  spatialPlain: Stage
  /** The tiles the nearest translucent layer marked, the distance field the rays go on through and the strands' voxels, where the image has them. */
  frontTiles: FrontTiles
  field: GlobalFieldRead
  hair: NonNullable<SampledLightsInputs['hairVoxels']>
  /** The histories the temporal filter reads and writes this image. */
  read: HistorySet
  written: HistorySet
  /** The compaction of the rays by kind, shared by the traces: its group, its arguments' groups a slot, and the lists' width. */
  compactGroup: GPUBindGroup
  readonly argsOver: GPUBindGroup[]
  lists: number
  readonly stages: Kit['stages']
  readonly groups: SampledKitState['groups']
  readonly b: Binds
}

/** The groups whose names and entries the context holds (`bindsOf`). */
type BoundName =
  | 'bitmask'
  | 'frontList'
  | 'frontArgs'
  | 'bitmaskListed'
  | 'listView'
  | 'listDown'
  | 'argsView'
  | 'argsDown'
  | 'clear'
  | 'compact'
  | 'compactArgs'
  | 'pagedShadow'
  | 'trace'
  | 'software'
  | 'hairTrace'
  | 'hash'
  | 'filterHash'
  | 'clearResolved'
  | 'temporal'
  | 'spatial'

/** Each group's names and entries; the sampling's and the shading's names one list every tile class
 *  reads, and their entries by class (`TILE_CLASS`). */
type Binds = Record<BoundName, Bound> & {
  readonly sample: unknown[]
  readonly sampleBy: readonly (() => GPUBindGroupEntry[])[]
  readonly shade: unknown[]
  readonly shadeBy: readonly (() => GPUBindGroupEntry[])[]
}

/** The pixel's layers and the lights, as the groups of the sampling, the shading and the spatial filter name them, written into `n` from `at`; the place past them. */
function putPixelKeys(n: unknown[], at: number, c: EncodeContext) {
  const { inputs } = c
  n[at] = c.colours
  n[at + 1] = c.emissiveAo
  n[at + 2] = c.words
  n[at + 3] = inputs.depth
  n[at + 4] = inputs.view
  n[at + 5] = inputs.lights
  return at + 6
}
const pixelEntries = (c: EncodeContext): GPUBindGroupEntry[] => {
  const { inputs, colours, words } = c
  return [
    { binding: D.colours, resource: colours },
    { binding: D.emissiveAo, resource: c.emissiveAo },
    { binding: D.words, resource: words },
    { binding: D.depth, resource: inputs.depth },
    { binding: D.view, resource: { buffer: inputs.view } },
    { binding: D.lights, resource: { buffer: inputs.lights } },
  ]
}

/** The light grid, the suns' ranks, the light patterns and, where the key has them, the light profiles: what the sampling and the shading read, written into `n` from `at`; the place past them. */
function putLightGridKeys(n: unknown[], at: number, c: EncodeContext) {
  const { inputs } = c
  n[at] = inputs.tiles
  n[at + 1] = inputs.sunRanks
  n[at + 2] = inputs.toonTables
  n[at + 3] = inputs.lightPattern
  n[at + 4] = inputs.lightProfile?.view
  n[at + 5] = inputs.lightProfile?.rectView
  return at + 6
}
const lightGridEntries = (c: EncodeContext): GPUBindGroupEntry[] => {
  const { inputs, key } = c
  return [
    { binding: D.tiles, resource: { buffer: inputs.tiles } },
    { binding: D.sunRanks, resource: { buffer: inputs.sunRanks } },
    { binding: D.toonTables, resource: { buffer: inputs.toonTables } },
    { binding: D.lightPatternAtlas, resource: inputs.lightPattern },
    ...(!key.profileless && inputs.lightProfile
      ? [
          { binding: D.lightProfileAtlas, resource: inputs.lightProfile.view },
          { binding: D.lightProfileSampler, resource: inputs.lightProfile.sampler },
          { binding: D.rectAtlas, resource: inputs.lightProfile.rectView },
          { binding: D.rectAtlasSampler, resource: inputs.lightProfile.rectSampler },
        ]
      : []),
  ]
}

/** The thin and lobe targets the class reads. */
const classTargetEntries = (c: EncodeContext, tileClass: TileClass): GPUBindGroupEntry[] => {
  const { surface } = c.inputs
  return [
    ...(CLASS_CUTS[tileClass].thin
      ? [{ binding: D.subsurface, resource: surface.subsurfaceView }]
      : []),
    ...(CLASS_CUTS[tileClass].lobes ? [{ binding: D.lobes, resource: surface.lobesView }] : []),
  ]
}

/** The parameters, the samples and rays, and the compaction by kind: what every trace reads of the rays, written into `n` from `at`; the place past them. */
function putRayKeys(n: unknown[], at: number, r: Resources) {
  n[at] = r.params
  n[at + 1] = r.samplesView
  n[at + 2] = r.raysView
  n[at + 3] = r.compactData
  n[at + 4] = r.compactCount
  return at + 5
}
const rayEntries = (r: Resources): GPUBindGroupEntry[] => [
  { binding: B.params, resource: { buffer: r.params } },
  { binding: B.samples, resource: r.samplesView },
  { binding: B.rays, resource: r.raysView },
  { binding: B.compactData, resource: { buffer: r.compactData } },
  { binding: B.compactCount, resource: { buffer: r.compactCount } },
]

/** The bindings the bitmask pass reads the draw's depth, view, lights and tiles through, and the bits it writes. */
function bitmaskEntries(c: EncodeContext): GPUBindGroupEntry[] {
  const { inputs, r, words } = c
  return [
    { binding: D.words, resource: words },
    { binding: D.depth, resource: inputs.depth },
    { binding: D.view, resource: { buffer: inputs.view } },
    { binding: D.lights, resource: { buffer: inputs.lights } },
    { binding: D.tiles, resource: { buffer: inputs.tiles } },
    { binding: B.tileBitmask, resource: r.bitmaskView },
  ]
}

/** The bindings of the uniform and the draw's lists of tiles, then the samples and rays it writes. */
function downSampleEntries(r: Resources): GPUBindGroupEntry[] {
  return [
    { binding: B.params, resource: { buffer: r.params } },
    { binding: B.downAllocator, resource: { buffer: r.downAllocator } },
    { binding: B.downData, resource: { buffer: r.downData } },
    { binding: B.samples, resource: r.samplesView },
    { binding: B.rays, resource: r.raysView },
  ]
}

/** The bindings of the uniform, the view's list of tiles and the resolved light written over them:
 *  what the clear of the resolved light binds, and the shading among the rest. */
function resolvedEntries(r: Resources): GPUBindGroupEntry[] {
  return [
    { binding: B.params, resource: { buffer: r.params } },
    { binding: B.tileAllocator, resource: { buffer: r.allocator } },
    { binding: B.tileData, resource: { buffer: r.data } },
    { binding: B.resolvedDiffuse, resource: r.resolvedDiffuseView },
    { binding: B.resolvedSpecular, resource: r.resolvedSpecularView },
  ]
}

/** The bindings of the filtered light: what the temporal pass writes and the spatial pass reads. */
function filteredEntries(views: {
  diffuse: GPUTextureView
  specular: GPUTextureView
  moments: GPUTextureView
  frames: GPUTextureView
}): GPUBindGroupEntry[] {
  return [
    { binding: B.filteredDiffuse, resource: views.diffuse },
    { binding: B.filteredSpecular, resource: views.specular },
    { binding: B.filteredMoments, resource: views.moments },
    { binding: B.filteredFrames, resource: views.frames },
  ]
}

/** The arguments of a list of tiles: its allocator and the dispatch arguments made from it. */
const argsEntries =
  (allocator: () => GPUBuffer, args: () => GPUBuffer) => (): GPUBindGroupEntry[] => [
    { binding: B.tileAllocator, resource: { buffer: allocator() } },
    { binding: B.tileArgs, resource: { buffer: args() } },
  ]

/** The groups of the tiles' bitmask and of the front's tiles: its list, its arguments and the bitmask's listed tiles. */
function frontListBinds(
  c: EncodeContext,
): Pick<Binds, 'bitmask' | 'frontList' | 'frontArgs' | 'bitmaskListed'> {
  return {
    bitmask: bound(6, () => bitmaskEntries(c)),
    frontList: bound(5, () => [
      { binding: B.params, resource: { buffer: c.r.params } },
      { binding: B.frontMask, resource: c.frontTiles.maskView },
      { binding: B.tileBitmask, resource: c.r.bitmaskView },
      { binding: B.tileAllocator, resource: { buffer: c.frontTiles.allocator } },
      { binding: B.tileData, resource: { buffer: c.frontTiles.data } },
    ]),
    frontArgs: bound(
      2,
      argsEntries(
        () => c.frontTiles.allocator,
        () => c.frontTiles.args,
      ),
    ),
    bitmaskListed: bound(8, () => [
      ...bitmaskEntries(c),
      { binding: B.tileAllocator, resource: { buffer: c.frontTiles.allocator } },
      { binding: B.tileData, resource: { buffer: c.frontTiles.data } },
    ]),
  }
}

/** The groups of the lists of tiles and their arguments, the view's and the downsampled view's. */
function viewListBinds(
  c: EncodeContext,
): Pick<Binds, 'listView' | 'listDown' | 'argsView' | 'argsDown'> {
  /** The list of the view's tiles, or of the downsampled view's. */
  const listEntries =
    (allocator: () => GPUBuffer, data: () => GPUBuffer) => (): GPUBindGroupEntry[] => [
      { binding: B.params, resource: { buffer: c.r.params } },
      { binding: B.tileBitmask, resource: c.r.bitmaskView },
      { binding: B.tileAllocator, resource: { buffer: allocator() } },
      { binding: B.tileData, resource: { buffer: data() } },
    ]
  return {
    listView: bound(
      4,
      listEntries(
        () => c.r.allocator,
        () => c.r.data,
      ),
    ),
    listDown: bound(
      4,
      listEntries(
        () => c.r.downAllocator,
        () => c.r.downData,
      ),
    ),
    argsView: bound(
      2,
      argsEntries(
        () => c.r.allocator,
        () => c.r.args,
      ),
    ),
    argsDown: bound(
      2,
      argsEntries(
        () => c.r.downAllocator,
        () => c.r.downArgs,
      ),
    ),
  }
}

/** The groups of the sampling: the clear of the samples, each tile class's sampling and the compaction of its rays. */
function sampleBinds(
  c: EncodeContext,
): Pick<Binds, 'clear' | 'sample' | 'sampleBy' | 'compact' | 'compactArgs'> {
  /** A tile class's sampling entries, a class a closure. */
  const sampleEntries = (tileClass: TileClass) => (): GPUBindGroupEntry[] => [
    ...pixelEntries(c),
    ...lightGridEntries(c),
    ...downSampleEntries(c.r),
    { binding: B.guideHistory, resource: { buffer: c.history } },
    { binding: B.blue, resource: c.inputs.noise },
    { binding: B.vectors, resource: c.vectors },
    ...classTargetEntries(c, tileClass),
  ]
  return {
    clear: bound(5, () => downSampleEntries(c.r)),
    sample: Array.from({ length: 22 }),
    sampleBy: TILE_CLASSES.map(sampleEntries),
    compact: bound(6, () => [
      { binding: B.params, resource: { buffer: c.r.params } },
      { binding: B.rays, resource: c.r.raysView },
      { binding: B.samples, resource: c.r.samplesView },
      { binding: D.lights, resource: { buffer: c.inputs.lights } },
      { binding: B.compactData, resource: { buffer: c.r.compactData } },
      { binding: B.compactCount, resource: { buffer: c.r.compactCount } },
    ]),
    compactArgs: bound(2, () => [
      { binding: B.compactCount, resource: { buffer: c.r.compactCount } },
      { binding: B.compactArgs, resource: { buffer: c.r.compactArgs } },
    ]),
  }
}

/** The groups of the rays' traces: through the shadow maps' pages, the screen, the distance field and the hair strands. */
function traceBinds(
  c: EncodeContext,
): Pick<Binds, 'pagedShadow' | 'trace' | 'software' | 'hairTrace'> {
  return {
    pagedShadow: bound(14, () => {
      const m = c.inputs.pagedShadow!
      return [
        { binding: D.colours, resource: c.colours },
        { binding: D.words, resource: c.words },
        { binding: D.lights, resource: { buffer: c.inputs.lights } },
        { binding: PAGED_SHADOW_TRACE_BINDING.uniforms, resource: { buffer: m.uniforms } },
        { binding: PAGED_SHADOW_TRACE_BINDING.pageTable, resource: { buffer: m.pageTable } },
        {
          binding: PAGED_SHADOW_TRACE_BINDING.projectionData,
          resource: { buffer: m.projectionData },
        },
        { binding: PAGED_SHADOW_TRACE_BINDING.pool, resource: { buffer: m.pool } },
        { binding: PAGED_SHADOW_TRACE_BINDING.view, resource: { buffer: m.view } },
        { binding: PAGED_SHADOW_TRACE_BINDING.noise, resource: c.inputs.noise },
        ...rayEntries(c.r),
      ]
    }),
    trace: bound(9, () => [
      { binding: D.colours, resource: c.colours },
      { binding: D.words, resource: c.words },
      { binding: D.lights, resource: { buffer: c.inputs.lights } },
      { binding: B.blue, resource: c.inputs.noise },
      ...rayEntries(c.r),
    ]),
    software: bound(7, () => [
      { binding: D.lights, resource: { buffer: c.inputs.lights } },
      ...rayEntries(c.r),
      ...c.field.readEntries(SOFTWARE_FIELD_BINDING),
    ]),
    hairTrace: bound(11, () => {
      const { set } = c.hair
      return [
        { binding: D.lights, resource: { buffer: c.inputs.lights } },
        { binding: 0, resource: { buffer: set.paramsBuffer } },
        { binding: 1, resource: { buffer: set.nodes } },
        { binding: 2, resource: { buffer: set.pageIndex } },
        { binding: 3, resource: { buffer: set.voxels } },
        {
          binding: HAIR_SURFACE_TRACE_SETTINGS,
          resource: { buffer: c.stages.hairTraceSettings },
        },
        ...rayEntries(c.r),
      ]
    }),
  }
}

/** The groups of the guide's hash: the samples hashed, then the hash filtered into the current guide. */
function hashBinds(c: EncodeContext): Pick<Binds, 'hash' | 'filterHash'> {
  return {
    hash: bound(3, () => [
      { binding: B.params, resource: { buffer: c.r.params } },
      { binding: B.samples, resource: c.r.samplesView },
      { binding: B.hashRaw, resource: { buffer: c.hashTarget } },
    ]),
    filterHash: bound(3, () => [
      { binding: B.params, resource: { buffer: c.r.params } },
      { binding: B.hashRaw, resource: { buffer: c.r.hashRaw } },
      { binding: B.guideCurrent, resource: { buffer: c.current } },
    ]),
  }
}

/** The groups of the shading: the clear of the resolved light and each tile class's shading. */
function shadeBinds(c: EncodeContext): Pick<Binds, 'clearResolved' | 'shade' | 'shadeBy'> {
  /** A tile class's shading entries, a class a closure. */
  const shadeEntries = (tileClass: TileClass) => (): GPUBindGroupEntry[] => [
    ...pixelEntries(c),
    ...lightGridEntries(c),
    ...resolvedEntries(c.r),
    { binding: B.samples, resource: c.r.samplesView },
    { binding: B.blue, resource: c.inputs.noise },
    ...classTargetEntries(c, tileClass),
  ]
  return {
    clearResolved: bound(5, () => resolvedEntries(c.r)),
    shade: Array.from({ length: 21 }),
    shadeBy: TILE_CLASSES.map(shadeEntries),
  }
}

/** The groups of the denoiser: the temporal pass and the spatial pass. */
function filterBinds(c: EncodeContext): Pick<Binds, 'temporal' | 'spatial'> {
  return {
    temporal: bound(16, () => {
      const { read, written, r } = c
      return [
        { binding: D.colours, resource: c.colours },
        { binding: D.words, resource: c.words },
        { binding: B.params, resource: { buffer: r.params } },
        { binding: B.resolvedDiffuse, resource: r.resolvedDiffuseView },
        { binding: B.resolvedSpecular, resource: r.resolvedSpecularView },
        { binding: B.historyDiffuse, resource: read.views.diffuse },
        { binding: B.historySpecular, resource: read.views.specular },
        { binding: B.historyMoments, resource: read.views.moments },
        { binding: B.historyFrames, resource: read.views.frames },
        ...filteredEntries(written.views),
        { binding: B.historySampler, resource: c.stages.historySampler },
        { binding: B.exposureBefore, resource: { buffer: read.exposure } },
        { binding: B.exposureNow, resource: { buffer: written.exposure } },
        { binding: B.vectors, resource: c.vectors },
      ]
    }),
    spatial: bound(18, () => {
      const { inputs, r, written } = c
      const debugPixels = inputs.debugPixels
      return [
        ...pixelEntries(c),
        { binding: D.lightPatternAtlas, resource: inputs.lightPattern },
        { binding: B.params, resource: { buffer: r.params } },
        { binding: B.resolvedDiffuse, resource: r.resolvedDiffuseView },
        ...filteredEntries(written.views),
        { binding: B.composite, resource: r.compositeView },
        { binding: B.blue, resource: inputs.noise },
        { binding: D.subsurface, resource: inputs.surface.subsurfaceView },
        { binding: D.lobes, resource: inputs.surface.lobesView },
        ...(debugPixels ? [{ binding: B.debugPixels, resource: debugPixels }] : []),
      ]
    }),
  }
}

/** Each group's names and entries over the view's context `c`, made once with it: the entries read `c` when a group is made. */
function bindsOf(c: EncodeContext): Binds {
  return {
    ...frontListBinds(c),
    ...viewListBinds(c),
    ...sampleBinds(c),
    ...traceBinds(c),
    ...hashBinds(c),
    ...shadeBinds(c),
    ...filterBinds(c),
  }
}

/** The view's context of `state`, made at its first image: the record the image writes over (`encodeImage`). The record
 *  is made apart (`newContext`): its dispatch closure captures it, and a call holding that closure made its scope at each
 *  image, the record standing or not. */
function contextOf(k: Kit, state: SampledKitState) {
  return (state.context ??= newContext(k, state))
}

/** The record of `contextOf`, made once a view. */
function newContext(k: Kit, state: SampledKitState) {
  const none = undefined as never
  const c: EncodeContext = {
    device: k.device,
    pass: none,
    run: (made, group, x, y = 1) => {
      const { pass } = c
      pass.setPipeline(made.get()!)
      pass.setBindGroup(0, group)
      pass.dispatchWorkgroups(Math.max(1, x), Math.max(1, y))
    },
    inputs: none,
    key: none,
    g: none,
    r: none,
    current: none,
    history: none,
    hashFilter: false,
    hashTarget: none,
    colours: none,
    words: none,
    emissiveAo: none,
    vectors: none,
    family: none,
    sampling: none,
    mapTrace: false,
    spatialDebug: none,
    spatialPlain: none,
    frontTiles: none,
    field: none,
    hair: none,
    read: none,
    written: none,
    compactGroup: none,
    argsOver: [none, none, none],
    lists: 0,
    stages: k.stages,
    groups: state.groups,
    b: none,
  }
  ;(c as { b: EncodeContext['b'] }).b = bindsOf(c)
  return c
}

/** What the image's context names of it let go, once its passes are encoded: no record of the view names the image's inputs, pass and
 *  resources past it. */
function letGoContext(c: EncodeContext) {
  const none = undefined as never
  c.pass = c.inputs = c.key = c.r = c.current = c.history = c.hashTarget = none
  c.colours = c.words = c.emissiveAo = c.vectors = c.frontTiles = c.field = c.hair = none
  c.read = c.written = c.compactGroup = none
  c.argsOver[0] = c.argsOver[1] = c.argsOver[2] = none
}

/** The tiles of the surfaces by mode, their lists and arguments, and the samples cleared where no light is drawn. */
function encodeTiles(c: EncodeContext) {
  const { pass, run, inputs, g, r, words, b, groups } = c
  const { fixed, clears } = c.stages
  let n = b.bitmask.named
  n[0] = words
  n[1] = inputs.depth
  n[2] = inputs.view
  n[3] = inputs.lights
  n[4] = inputs.tiles
  n[5] = r.bitmaskView
  const bitmaskGroup = groups.bitmask.get(n, b.bitmask.entries)
  const listed = inputs.frontTiles && c.stages.frontTiles
  if (listed) {
    c.frontTiles = inputs.frontTiles!
    encodeFrontTiles(c, c.frontTiles, listed)
  } else run(fixed.bitmask, bitmaskGroup, g.tiles[0], g.tiles[1])
  n = b.listView.named
  n[0] = r.params
  n[1] = r.bitmaskView
  n[2] = r.allocator
  n[3] = r.data
  run(
    fixed.listView,
    groups.listView.get(n, b.listView.entries),
    ceilDiv(g.tiles[0], SAMPLED_GROUP),
    ceilDiv(g.tiles[1], SAMPLED_GROUP),
  )
  n = b.listDown.named
  n[0] = r.params
  n[1] = r.bitmaskView
  n[2] = r.downAllocator
  n[3] = r.downData
  run(
    fixed.listDown,
    groups.listDown.get(n, b.listDown.entries),
    ceilDiv(g.downsampledTiles[0], SAMPLED_GROUP),
    ceilDiv(g.downsampledTiles[1], SAMPLED_GROUP),
  )
  n = b.argsView.named
  n[0] = r.allocator
  n[1] = r.args
  run(fixed.args, groups.argsView.get(n, b.argsView.entries), 1)
  n = b.argsDown.named
  n[0] = r.downAllocator
  n[1] = r.downArgs
  run(fixed.args, groups.argsDown.get(n, b.argsDown.entries), 1)
  n = b.clear.named
  n[0] = r.params
  n[1] = r.downAllocator
  n[2] = r.downData
  n[3] = r.samplesView
  n[4] = r.raysView
  const clearGroup = groups.clear.get(n, b.clear.entries)
  pass.setPipeline(clears.get()!)
  pass.setBindGroup(0, clearGroup)
  pass.dispatchWorkgroupsIndirect(r.downArgs, tileArgsAt(SAMPLED_TILE.empty))
}

/** The bits of the tiles the front layer's pass marked (`FrontTiles`), the others read as empty: the list of the marked tiles is built (the bits cleared), then the dispatch of the bits is indirect over it. */
function encodeFrontTiles(
  c: EncodeContext,
  tiles: FrontTiles,
  stages: NonNullable<EncodeContext['stages']['frontTiles']>,
) {
  const { pass, run, inputs, g, r, words, groups, b } = c
  let n = b.frontList.named
  n[0] = r.params
  n[1] = tiles.maskView
  n[2] = r.bitmaskView
  n[3] = tiles.allocator
  n[4] = tiles.data
  run(
    stages.list,
    groups.frontList.get(n, b.frontList.entries),
    ceilDiv(g.tiles[0], SAMPLED_GROUP),
    ceilDiv(g.tiles[1], SAMPLED_GROUP),
  )
  n = b.frontArgs.named
  n[0] = tiles.allocator
  n[1] = tiles.args
  run(stages.args, groups.frontArgs.get(n, b.frontArgs.entries), 1)
  n = b.bitmaskListed.named
  n[0] = words
  n[1] = inputs.depth
  n[2] = inputs.view
  n[3] = inputs.lights
  n[4] = inputs.tiles
  n[5] = r.bitmaskView
  n[6] = tiles.allocator
  n[7] = tiles.data
  const bitsGroup = groups.bitmaskListed.get(n, b.bitmaskListed.entries)
  pass.setPipeline(stages.bitmask.get()!)
  pass.setBindGroup(0, bitsGroup)
  pass.dispatchWorkgroupsIndirect(tiles.args, 0)
}

/** The draw of the lights of each tile, by mode. */
function encodeDraws(c: EncodeContext) {
  const { pass, inputs, r, history, vectors, family, sampling, b } = c
  const n = b.sample
  let at = putPixelKeys(n, 0, c)
  at = putLightGridKeys(n, at, c)
  n[at] = r.params
  n[at + 1] = r.downAllocator
  n[at + 2] = r.downData
  n[at + 3] = r.samplesView
  n[at + 4] = r.raysView
  n[at + 5] = history
  n[at + 6] = inputs.noise
  n[at + 7] = vectors
  n[at + 8] = inputs.surface.subsurfaceView
  n[at + 9] = inputs.surface.lobesView
  for (let k = 0; k < SAMPLING_MODES.length; k++) {
    const { mode, tileClass } = SAMPLING_MODES[k]!
    const sampleGroup = sampling.sample.get(tileClass)!.get(n, b.sampleBy[tileClass]!)
    pass.setPipeline(family.stages.get(mode)!.get()!)
    pass.setBindGroup(0, sampleGroup)
    pass.dispatchWorkgroupsIndirect(r.downArgs, tileArgsAt(mode))
  }
}

/** The compaction of the rays by their kind, shared by the traces, written into the context: the groups, and the lists' width. */
function compactionOf(c: EncodeContext) {
  const { inputs, g, r, groups, b } = c
  let n = b.compact.named
  n[0] = r.params
  n[1] = r.raysView
  n[2] = r.samplesView
  n[3] = inputs.lights
  n[4] = r.compactData
  n[5] = r.compactCount
  c.compactGroup = groups.compact.get(n, b.compact.entries)
  n = b.compactArgs.named
  n[0] = r.compactCount
  n[1] = r.compactArgs
  for (let slot = 0; slot < 3; slot++)
    c.argsOver[slot] = groups.compactArgs[slot]!.get(n, b.compactArgs.entries)
  c.lists = ceilDiv(g.sampleView[0], SAMPLED_GROUP)
}

/** The lights the maps shadow, traced through them before the screen's trace takes the rays that remain. */
function traceMaps(c: EncodeContext) {
  const { pass, run, inputs, g, r, colours, words, groups, b } = c
  const { pagedShadowStages, pagedShadowClosures, compacts } = c.stages
  // The lights the maps shadow are traced through them, before the screen's trace takes the rays that remain.
  const m = inputs.pagedShadow!
  run(compacts[2]!.list, c.compactGroup, c.lists, ceilDiv(g.sampleView[1], SAMPLED_GROUP))
  run(compacts[2]!.args, c.argsOver[2]!, 1)
  const n = b.pagedShadow.named
  n[0] = colours
  n[1] = words
  n[2] = inputs.lights
  n[3] = m.uniforms
  n[4] = m.pageTable
  n[5] = m.projectionData
  n[6] = m.pool
  n[7] = m.view
  n[8] = inputs.noise
  putRayKeys(n, 9, r)
  const mapGroup = groups.pagedShadow.get(n, b.pagedShadow.entries)
  const classic = inputs.classicShadows ? 1 : 0
  pass.setPipeline(
    (inputs.key.closures ? pagedShadowClosures[classic]!() : pagedShadowStages[classic]!).get()!,
  )
  pass.setBindGroup(0, mapGroup)
  pass.setBindGroup(1, inputs.reflection)
  pass.dispatchWorkgroupsIndirect(r.compactArgs, compactArgsAt(2))
}

/** The rays of the surfaces traced through the screen. */
function traceScreen(c: EncodeContext) {
  const { pass, run, inputs, g, r, colours, words, groups, b } = c
  const { traceStage, traceClosures, compacts } = c.stages
  run(compacts[0]!.list, c.compactGroup, c.lists, ceilDiv(g.sampleView[1], SAMPLED_GROUP))
  run(compacts[0]!.args, c.argsOver[0]!, 1)
  const n = b.trace.named
  n[0] = colours
  n[1] = words
  n[2] = inputs.lights
  n[3] = inputs.noise
  putRayKeys(n, 4, r)
  const traceGroup = groups.trace.get(n, b.trace.entries)
  pass.setPipeline((inputs.key.closures ? traceClosures() : traceStage).get()!)
  pass.setBindGroup(0, traceGroup)
  pass.setBindGroup(1, inputs.reflection)
  pass.dispatchWorkgroupsIndirect(r.compactArgs, compactArgsAt(0))
}

/** What the screen left goes on through the distance field, and what that left visible through the strands' voxels. */
function traceField(c: EncodeContext, field: GlobalFieldRead) {
  const { pass, run, inputs, g, r, device, groups, b } = c
  const { softwareStage, hairTrace, compacts, hairTraceSettings, hairTraceWords } = c.stages
  // What the screen left goes on through the distance field.
  run(compacts[1]!.list, c.compactGroup, c.lists, ceilDiv(g.sampleView[1], SAMPLED_GROUP))
  run(compacts[1]!.args, c.argsOver[1]!, 1)
  c.field = field
  let n = b.software.named
  n[0] = inputs.lights
  n[putRayKeys(n, 1, r)] = field.readGeneration
  const softwareGroup = groups.software.get(n, b.software.entries)
  pass.setPipeline(softwareStage.get()!)
  pass.setBindGroup(0, softwareGroup)
  pass.setBindGroup(1, inputs.reflection)
  pass.dispatchWorkgroupsIndirect(r.compactArgs, compactArgsAt(1))
  if (!inputs.hairVoxels) return
  // What the distance field left visible is marched through the strands' voxels.
  const { set, settings: voxel } = (c.hair = inputs.hairVoxels)
  hairTraceWords[0] = voxel.densityScaleShadow
  hairTraceWords[1] = 0
  hairTraceWords[2] = voxel.steppingScaleShadow
  hairTraceWords[3] = HAIR_SURFACE_OCCLUSION
  device.queue.writeBuffer(hairTraceSettings, 0, hairTraceWords)
  n = b.hairTrace.named
  n[0] = inputs.lights
  n[1] = set.paramsBuffer
  n[2] = set.nodes
  n[3] = set.pageIndex
  n[4] = set.voxels
  n[5] = hairTraceSettings
  putRayKeys(n, 6, r)
  const hairGroup = groups.hairTrace.get(n, b.hairTrace.entries)
  pass.setPipeline(hairTrace().get()!)
  pass.setBindGroup(0, hairGroup)
  pass.setBindGroup(1, inputs.reflection)
  pass.dispatchWorkgroupsIndirect(r.compactArgs, compactArgsAt(1))
}

/** The hash of what each tile saw, then every pixel of the tiles of each mode lit by the lights its samples drew, resolved for the filters. */
function encodeShading(c: EncodeContext) {
  const { pass, run, inputs, g, r, current, family, hashFilter, groups, b } = c
  const { fixed, clearResolved } = c.stages
  c.hashTarget = hashFilter ? r.hashRaw : current
  let n = b.hash.named
  n[0] = r.params
  n[1] = r.samplesView
  n[2] = c.hashTarget
  run(fixed.hash, groups.hash.get(n, b.hash.entries), g.tiles[0], g.tiles[1])
  if (hashFilter) {
    n = b.filterHash.named
    n[0] = r.params
    n[1] = r.hashRaw
    n[2] = current
    run(
      fixed.filterHash,
      groups.filterHash.get(n, b.filterHash.entries),
      ceilDiv(g.tiles[0], SAMPLED_GROUP),
      ceilDiv(g.tiles[1], SAMPLED_GROUP),
    )
  }
  // The empty tiles, which the shading below never visits, are marked invalid so they do not keep the last image's light.
  n = b.clearResolved.named
  n[0] = r.params
  n[1] = r.allocator
  n[2] = r.data
  n[3] = r.resolvedDiffuseView
  n[4] = r.resolvedSpecularView
  const clearResolvedGroup = groups.clearResolved.get(n, b.clearResolved.entries)
  pass.setPipeline(clearResolved.get()!)
  pass.setBindGroup(0, clearResolvedGroup)
  pass.dispatchWorkgroupsIndirect(r.args, tileArgsAt(SAMPLED_TILE.empty))
  // Every pixel of the tiles of each mode, lit by the lights its samples drew, resolved for the filters.
  n = b.shade
  let at = putPixelKeys(n, 0, c)
  at = putLightGridKeys(n, at, c)
  n[at] = r.params
  n[at + 1] = r.allocator
  n[at + 2] = r.data
  n[at + 3] = r.samplesView
  n[at + 4] = r.resolvedDiffuseView
  n[at + 5] = r.resolvedSpecularView
  n[at + 6] = inputs.noise
  n[at + 7] = inputs.surface.subsurfaceView
  n[at + 8] = inputs.surface.lobesView
  for (let k = 0; k < SAMPLING_MODES.length; k++) {
    const { mode, tileClass } = SAMPLING_MODES[k]!
    const shadeGroup = c.sampling.shade.get(tileClass)!.get(n, b.shadeBy[tileClass]!)
    pass.setPipeline(family.shading.get(mode)!.get()!)
    pass.setBindGroup(0, shadeGroup)
    pass.dispatchWorkgroupsIndirect(r.args, tileArgsAt(mode))
  }
}

/** One set of the denoisers' history; the two take turns with the guides. */
type HistorySet = ReturnType<typeof historySet>

/** The resolved light blended with the history of the image before, then filtered over the neighbours. */
function encodeDenoise(c: EncodeContext) {
  const turnOf = c.current === c.r.guides[0] ? 0 : 1
  c.written = c.r.histories[turnOf]
  c.read = c.r.histories[turnOf ^ 1]
  encodeTemporal(c)
  encodeSpatial(c)
}

/** The resolved light blended with the history of the image before (`read`), into `written`. */
function encodeTemporal(c: EncodeContext) {
  const { pass, inputs, g, r, colours, words, vectors, read, written, b } = c
  const n = b.temporal.named
  n[0] = colours
  n[1] = words
  n[2] = r.params
  n[3] = r.resolvedDiffuseView
  n[4] = r.resolvedSpecularView
  n[5] = read.views.diffuse
  n[6] = read.views.specular
  n[7] = read.views.moments
  n[8] = read.views.frames
  n[9] = written.views.diffuse
  n[10] = written.views.specular
  n[11] = written.views.moments
  n[12] = written.views.frames
  n[13] = read.exposure
  n[14] = written.exposure
  n[15] = vectors
  const temporalGroup = c.groups.temporal.get(n, b.temporal.entries)
  pass.setPipeline(c.stages.temporalStage.get()!)
  pass.setBindGroup(0, temporalGroup)
  pass.setBindGroup(1, inputs.reflection)
  pass.dispatchWorkgroups(ceilDiv(g.view[0], SAMPLED_GROUP), ceilDiv(g.view[1], SAMPLED_GROUP))
}

/** The light `written` by the temporal pass filtered over the neighbours, its detail put back: the light to add to the lit image. */
function encodeSpatial(c: EncodeContext) {
  const { pass, inputs, g, r, groups, written, b } = c
  const debugPixels = inputs.debugPixels
  const n = b.spatial.named
  const at = putPixelKeys(n, 0, c)
  n[at] = inputs.lightPattern
  n[at + 1] = r.params
  n[at + 2] = r.resolvedDiffuseView
  n[at + 3] = written.views.diffuse
  n[at + 4] = written.views.specular
  n[at + 5] = written.views.moments
  n[at + 6] = written.views.frames
  n[at + 7] = r.compositeView
  n[at + 8] = inputs.noise
  n[at + 9] = inputs.surface.subsurfaceView
  n[at + 10] = inputs.surface.lobesView
  n[at + 11] = debugPixels
  const spatialGroup = (debugPixels ? groups.spatialDebug : groups.spatial).get(
    n,
    b.spatial.entries,
  )
  pass.setPipeline((debugPixels ? c.spatialDebug : c.spatialPlain).get()!)
  pass.setBindGroup(0, spatialGroup)
  pass.dispatchWorkgroups(ceilDiv(g.view[0], SAMPLED_GROUP), ceilDiv(g.view[1], SAMPLED_GROUP))
}

/** What the next passes read of the image, written into the view's record (made at its first image). */
function samplesOf(
  state: SampledKitState,
  g: SampledGeometry,
  r: Resources,
  current: GPUBuffer,
): SampledSamples {
  const filtered = r.histories[current === r.guides[0] ? 0 : 1].views
  const out = (state.samples ??= {
    geometry: g,
    samples: r.samplesView,
    rays: r.raysView,
    tileBitmask: r.bitmaskView,
    downAllocator: r.downAllocator,
    downData: r.downData,
    downArgs: r.downArgs,
    guide: current,
    params: r.params,
    resolvedDiffuse: r.resolvedDiffuseView,
    filtered,
    composite: r.compositeView,
    debug: {
      compactCount: r.compactCount,
      allocator: r.allocator,
      data: r.data,
      downAllocator: r.downAllocator,
      downData: r.downData,
    },
    resolvedSpecular: r.resolvedSpecularView,
  })
  out.geometry = g
  out.samples = r.samplesView
  out.rays = r.raysView
  out.tileBitmask = r.bitmaskView
  out.downAllocator = r.downAllocator
  out.downData = r.downData
  out.downArgs = r.downArgs
  out.guide = current
  out.params = r.params
  out.resolvedDiffuse = r.resolvedDiffuseView
  out.filtered = filtered
  out.composite = r.compositeView
  out.resolvedSpecular = r.resolvedSpecularView
  const { debug } = out
  debug.compactCount = r.compactCount
  debug.allocator = r.allocator
  debug.data = r.data
  debug.downAllocator = r.downAllocator
  debug.downData = r.downData
  return out
}

/** A view's bind groups let go, the next image making them again. */
function releaseGroups(state: SampledKitState) {
  for (const group of Object.values(state.groups).flat()) group.release()
  releaseSamplingGroups(state)
  state.frontLight?.release()
}

/** A view's groups let go and its resources retired one by one (never destroyed at once), the next image making them again; what its records
 *  named of them let go. */
function releaseKit(k: Kit, state: SampledKitState) {
  releaseGroups(state)
  if (state.resources) state.resources.release((held) => retire(k.device, held))
  state.resources = undefined
  state.held = undefined
  state.samples = undefined
  state.madeFor[0] = -1
}

/** The one-texel stand-in for the motion vectors of an input that has none. */
function noVectorsOf(device: GPUDevice) {
  const texture = device.createTexture({
    label: 'Trillion3D sampled no vectors',
    size: [1, 1],
    format: 'rg32uint',
    usage: GPUTextureUsage.TEXTURE_BINDING,
  })
  return { texture, view: texture.createView() }
}

/** Whether the resources `state` holds were made for an image of geometry `g` and `lights` lights: compared number by number. */
function fitsResources(state: SampledKitState, g: SampledGeometry, lights: number) {
  const m = state.madeFor
  return (
    !!state.resources &&
    m[0] === g.view[0] &&
    m[1] === g.view[1] &&
    m[2] === g.downsample[0] &&
    m[3] === g.downsample[1] &&
    m[4] === g.samplesPerPixel[0] &&
    m[5] === g.samplesPerPixel[1] &&
    m[6] === lights
  )
}

/** The resources of the image's size and the uniform of the image written, the allocators cleared: the guide of the image before taken for the history only if that was the last one encoded. */
function prepareImage(
  k: Kit,
  state: SampledKitState,
  encoder: GPUCommandEncoder,
  inputs: SampledLightsInputs,
  settings: SampledLightsSettings,
  g: SampledGeometry,
) {
  const { device } = k
  const input = inputs.input
  // The guide holds the image before only if that was the last one encoded: after a pause, a cut or a skipped image it holds nothing to guide by.
  let historyValid = followsLast(state.lastImage, inputs.image)
  state.lastImage = inputs.image
  if (!fitsResources(state, g, inputs.lightCount)) {
    releaseKit(k, state)
    state.resources = makeResources(device, g, inputs.lightCount)
    const m = state.madeFor
    m[0] = g.view[0]
    m[1] = g.view[1]
    m[2] = g.downsample[0]
    m[3] = g.downsample[1]
    m[4] = g.samplesPerPixel[0]
    m[5] = g.samplesPerPixel[1]
    m[6] = inputs.lightCount
    historyValid = false
  }
  const resources = state.resources!
  state.turn ^= 1
  const held = (state.held ??= {
    r: resources,
    current: resources.guides[state.turn]!,
    history: resources.guides[state.turn ^ 1]!,
    frame: inputs.frame,
  })
  held.r = resources
  held.current = resources.guides[state.turn]!
  held.history = resources.guides[state.turn ^ 1]!
  held.frame = inputs.frame
  const image = state.image
  image.frame = inputs.frame
  image.history = historyValid
  image.historyTiles = g.tiles
  image.textured = false
  image.previousViewProjection = inputs.previousViewProjection
  image.fastClear = settings.sampledLightsFastClear
  image.soft = sampledSoftShadows(inputs.settings, input)
  image.specularOnly =
    input === 'frontTranslucency' && inputs.settings.sampledLightsFrontLayerSpecularOnly
  image.lightCount = inputs.lightCount
  image.stochasticClosures = inputs.stochasticClosures
  device.queue.writeBuffer(
    held.r.params,
    0,
    writeSampledParams(state.paramWords, g, settings, image).buffer,
  )
  encoder.clearBuffer(held.r.allocator)
  encoder.clearBuffer(held.r.downAllocator)
  encoder.clearBuffer(held.r.compactCount)
}

/**
 * Whether the pipelines the image asks for are compiled, every one not compiled swapped in (`stageSwapped`): asked for the session's first
 * image, which waits for them; after it started, no frame held — the image lit without the sampled lighting, the lights walked one by
 * one by the passes it leaves (`litLast`) —, a page's read waiting for them and their landing drawing a view at rest again. Stage by
 * stage, every one followed whatever the others answer; nothing made.
 */
function imageReady(
  k: Kit,
  inputs: SampledLightsInputs,
  family: SamplingFamily,
  tracing: boolean,
  mapTrace: boolean,
) {
  const { fixed, clears, compacts } = k.stages
  const d = k.device,
    { gate } = inputs
  let ready = stageSwapped(d, fixed.bitmask, gate)
  ready = stageSwapped(d, fixed.listView, gate) && ready
  ready = stageSwapped(d, fixed.listDown, gate) && ready
  ready = stageSwapped(d, fixed.args, gate) && ready
  ready = stageSwapped(d, fixed.hash, gate) && ready
  ready = stageSwapped(d, fixed.filterHash, gate) && ready
  ready = stageSwapped(d, clears, gate) && ready
  ready = stageSwapped(d, k.stages.clearResolved, gate) && ready
  const front = inputs.frontTiles && k.stages.frontTiles
  if (front) {
    ready = stageSwapped(d, front.list, gate) && ready
    ready = stageSwapped(d, front.args, gate) && ready
    ready = stageSwapped(d, front.bitmask, gate) && ready
  }
  for (let at = 0; at < SAMPLING_MODES.length; at++) {
    const { mode } = SAMPLING_MODES[at]!
    ready = stageSwapped(d, family.stages.get(mode), gate) && ready
    ready = stageSwapped(d, family.shading.get(mode), gate) && ready
  }
  if (!tracing) return ready
  const {
    traceStage,
    traceClosures,
    softwareStage,
    hairTrace,
    pagedShadowStages,
    pagedShadowClosures,
  } = k.stages
  const closures = !!inputs.key.closures
  ready = stageSwapped(d, closures ? traceClosures() : traceStage, gate) && ready
  ready = stageSwapped(d, compacts[0]!.list, gate) && ready
  ready = stageSwapped(d, compacts[0]!.args, gate) && ready
  if (inputs.field) {
    ready = stageSwapped(d, compacts[1]!.list, gate) && ready
    ready = stageSwapped(d, compacts[1]!.args, gate) && ready
    ready = stageSwapped(d, softwareStage, gate) && ready
    if (inputs.hairVoxels) ready = stageSwapped(d, hairTrace(), gate) && ready
  }
  if (mapTrace) {
    const classic = inputs.classicShadows ? 1 : 0
    ready = stageSwapped(d, compacts[2]!.list, gate) && ready
    ready = stageSwapped(d, compacts[2]!.args, gate) && ready
    const paged = closures ? pagedShadowClosures[classic]!() : pagedShadowStages[classic]!
    ready = stageSwapped(d, paged, gate) && ready
  }
  ready = stageSwapped(d, k.stages.temporalStage, gate) && ready
  ready = stageSwapped(d, k.stages.spatialStage, gate) && ready
  if (closures) ready = stageSwapped(d, k.spatialClosures(), gate) && ready
  if (inputs.debugPixels) ready = stageSwapped(d, k.spatialDebug(closures), gate) && ready
  return ready
}

/** What the light complexity view reads of the image: the sampling's own weighing layout, the guide, the noise and the vectors, and the pixel's layers and the light grid the cost reads. */
function complexityImage(c: EncodeContext): ComplexityImage {
  const { inputs, key, r, history, vectors, words } = c
  const surface = inputs.surface
  const groupKeys: unknown[] = []
  putLightGridKeys(groupKeys, putPixelKeys(groupKeys, 0, c), c)
  groupKeys.push(r.params, history, inputs.noise, vectors)
  groupKeys.push(surface.subsurfaceView, surface.lobesView)
  return {
    key,
    front: inputs.input === 'frontTranslucency',
    textured: inputs.texturedRects,
    layoutEntries: [
      ...weighingLayoutEntries(key),
      ...guideLayoutEntries(),
      ...classTargetLayoutEntries(TILE_CLASS.complex),
    ],
    groupKeys,
    groupEntries: () => [
      ...pixelEntries(c),
      ...lightGridEntries(c),
      { binding: B.params, resource: { buffer: r.params } },
      { binding: B.guideHistory, resource: { buffer: history } },
      { binding: B.blue, resource: inputs.noise },
      { binding: B.vectors, resource: vectors },
      ...classTargetEntries(c, TILE_CLASS.complex),
    ],
    cost: {
      words,
      depth: inputs.depth,
      view: inputs.view,
      lights: inputs.lights,
      tiles: inputs.tiles,
      sunRanks: inputs.sunRanks,
      params: r.params,
      size: c.g.view,
    },
  }
}

/**
 * Encodes the first lot of passes of an image (`SampledLightsInputs`) into `encoder`, or nothing while a pipeline compiles.
 * Returns what the next passes read. Everything an image writes is the view's own, written over in place (`SampledKitState`): an image
 * makes nothing once its groups stand.
 */
function encodeImage(
  k: Kit,
  encoder: GPUCommandEncoder,
  state: SampledKitState,
  inputs: SampledLightsInputs,
  phase: SampledPhase,
): SampledSamples | undefined {
  const { device } = k
  const input = inputs.input
  const settings = sampledSettingsOf(inputs.settings, input, state.frontSettings)
  const { key } = inputs
  if (!key.profileless && !inputs.lightProfile) throw new Error('SAMPLED_LIGHT_PROFILE_MISSING')
  const g = writeSampledGeometry(
    state.geometry,
    inputs.width,
    inputs.height,
    sampledDownsampleFactor(settings, input),
    sampledSamplesForInput(settings, input),
  )
  const family = k.cache.samplingFor(key, inputs.texturedRects, state.sampling?.family)
  // The screen trace gates itself on its setting (the uniform); the software trace needs the field.
  const tracing = !!inputs.reflection
  const mapTrace =
    tracing && !!inputs.pagedShadow && settings.sampledLightsShadowMethod === 'pagedShadowMap'
  if (!imageReady(k, inputs, family, tracing, mapTrace)) return undefined
  if (phase === 'traces' && state.held?.frame !== inputs.frame) return undefined
  if (phase !== 'traces') prepareImage(k, state, encoder, inputs, settings, g)
  const { r, current, history } = state.held!
  const stores = inputs.surface.stores()
  const vectors = inputs.vectors ?? (k.noVectors ??= noVectorsOf(device)).view
  // The change of each light's power (`lightPower.ts`), into the ratios the draw reads in the guide of the image before, and the ranks the lights had in the image before, the second half of the same buffer: the live lights' words only.
  if (phase !== 'traces') {
    const live = Math.min(inputs.liveLights, inputs.lightCount) * 4
    encoder.copyBufferToBuffer(inputs.power, 0, history, guideRatiosAt(g) * 4, live)
    encoder.copyBufferToBuffer(
      inputs.power,
      inputs.power.size / 2,
      history,
      ranksAt(g, inputs.lightCount) * 4,
      live,
    )
  }
  const c = contextOf(k, state)
  c.pass = encoder.beginComputePass(PASS)
  c.inputs = inputs
  c.key = key
  c.g = g
  c.r = r
  c.current = current
  c.history = history
  c.hashFilter = hashFilterOn(settings)
  c.colours = stores[0]
  c.words = stores[1]
  c.emissiveAo = inputs.surface.views()[2]!
  c.vectors = vectors
  c.family = family
  c.sampling = samplingGroupsOf(k, state, family)
  c.mapTrace = mapTrace
  c.spatialDebug = inputs.debugPixels ? k.spatialDebug(key.closures) : k.stages.spatialStage
  c.spatialPlain = key.closures ? k.spatialClosures() : k.stages.spatialStage
  if (phase !== 'traces') {
    encodeTiles(c)
    encodeDraws(c)
    if (inputs.complexity)
      k.complexity().encode(c.pass, complexityImage(c), inputs.complexity, inputs.gate)
  }
  if (phase !== 'samples') {
    if (tracing) {
      compactionOf(c)
      if (mapTrace) traceMaps(c)
      traceScreen(c)
      if (inputs.field) traceField(c, inputs.field)
    }
    encodeShading(c)
    if (inputs.reflection) encodeDenoise(c)
  }
  c.pass.end()
  letGoContext(c)
  return samplesOf(state, g, r, current)
}

/** The maker of a device's stages over one group each: started at once, prepared off the frame and
 *  swapped in by the images that bind them (`imageReady`), `failed` hearing a compile that failed. */
const stageMakerOf =
  (device: GPUDevice, failed: (error: unknown) => void): StageMaker =>
  (layout, module, entry, label, constants) => {
    const made = preparedComputeStage(
      device,
      device.createPipelineLayout({ bindGroupLayouts: [layout] }),
      module,
      entry,
      constants,
      label,
    )
    made.prepare().catch(failed)
    return made
  }

/** The kit's stages made at their first ask (`Kit.spatialDebug`, `spatialClosures`, `complexity`),
 *  and `release`, which gives the light complexity's resources back, retired. */
function createAskedStages(device: GPUDevice, layouts: Layouts, failed: (error: unknown) => void) {
  const spatialDebug = [false, true].map((closures) =>
    lazily(() =>
      startedComputeStage(
        device,
        [layouts.spatialDebug],
        spatialWgsl(true, closures),
        SPATIAL_ENTRY,
        `Trillion3D sampled spatial filter debug${closures ? ', several closures' : ''}`,
        failed,
      ),
    ),
  )
  let spatialClosures: Stage | undefined
  let complexity: ReturnType<typeof createLightComplexity> | undefined
  const stages: Pick<Kit, 'complexity' | 'spatialDebug' | 'spatialClosures'> = {
    complexity: () => (complexity ??= createLightComplexity(device, failed)),
    spatialDebug: (closures) => spatialDebug[closures ? 1 : 0]!(),
    spatialClosures: () =>
      (spatialClosures ??= startedComputeStage(
        device,
        [layouts.spatial],
        spatialWgsl(false, true),
        SPATIAL_ENTRY,
        'Trillion3D sampled spatial filter, several closures',
        failed,
      )),
  }
  const release = () => {
    complexity?.release()
  }
  return { stages, release }
}

/**
 * The sampled lighting's first lot of passes for a device: the pipelines (started off the frame and swapped in by the images that bind them, `imageReady`; the sampling's by key) and the resources of the
 * size of the last image. `failed` hears a compile that failed.
 */
export function createSampledLights(
  device: GPUDevice,
  failed: (error: unknown) => void,
  front = false,
) {
  const layouts = makeLayouts(device)
  const stage = stageMakerOf(device, failed)
  const frontLight = createFrontLight(device, stage)
  const asked = createAskedStages(device, layouts, failed)
  const kit: Kit = {
    device,
    ...asked.stages,
    stages: {
      ...createTileStages(device, layouts, stage, front),
      ...createTraceStages(device, failed, layouts, stage),
      ...createFilterStages(device, failed, layouts),
    },
    layouts,
    frontLightLayout: frontLight.layout,
    cache: createSamplingCache(device, stage, front),
  }
  return {
    /** The state of a view, made at its first image; the view's record frees it with `release`. */
    newState: () => newState(kit),
    encode: (
      state: SampledKitState,
      encoder: GPUCommandEncoder,
      inputs: SampledLightsInputs,
      phase: SampledPhase = 'all',
    ) => encodeImage(kit, encoder, state, inputs, phase),
    /** Copies the layer's light to where the blend reads it, through the group of the view's `state`; false while its kernel compiles, its landing told `gate`. */
    packFrontLight(
      state: SampledKitState,
      encoder: GPUCommandEncoder,
      composite: GPUTextureView,
      words: GPUTextureView,
      traced: GPUTextureView,
      size: readonly [number, number],
      gate: LandingGate,
      mark?: number,
    ) {
      state.frontLight ??= createPassGroup(device, kit.frontLightLayout)
      const group = state.frontLight
      return frontLight.pack(group, encoder, composite, words, traced, size, gate, mark)
    },
    /** Counts image `image` of the device (once, whatever the number of views that encode it): the sampling families nobody asked for during a while are let go. */
    tick: () => kit.cache.tick(),
    /** Frees a view's kit state when the sampled lighting is off for it (the next image that turns it on makes it again). */
    release: (state: SampledKitState) => releaseKit(kit, state),
    /** Gives the kit's own resources back, each an image being encoded may still name retired. */
    dispose() {
      asked.release()
      retire(device, kit.stages.hairTraceSettings)
      if (kit.noVectors) retire(device, kit.noVectors.texture)
      kit.noVectors = undefined
    },
  }
}
