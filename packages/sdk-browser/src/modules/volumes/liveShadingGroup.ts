import { type WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { noiseViewOn } from '../../gpu/noise/blueNoiseTextures.ts'
import { fogReadOf } from '../../frame/render/fogSphereGpu.ts'
import { fogReadBindEntries } from '../../lighting/fog/read.ts'
import { fogGraphMaps } from '../../frame/render/fogGraphMaps.ts'
import { velocityTargetOf } from '../../post/taa/volumeVelocity.ts'
import { type VolumeHoldout } from '../../post/volumeHoldout.ts'
import { pagedShadowOrStandIns } from '../../lighting/shadows/pagedShadow/frame/pagedShadowConsumers.ts'
import {
  DENSITY_VOLUME_BINDING,
  DENSITY_VOLUME_FOG_BINDINGS,
  svtBindings,
} from './liveShadingProgram.ts'
import { type BeerBind } from './beerShadowMapGpu.ts'
import { ADAPTIVE_VOLUME_SHADOW_BUILD_PARAMS_BYTES } from './liveShadingAdaptiveVolumeShadowWgsl.ts'
import { type SparseVolumeFrameGpu } from './sparseVolumeGpu.ts'
import { bufferOf, type Program, type State } from './liveShadingState.ts'

/** What a volume's group binds apart from the buffers and images that change from pass to pass. */
export interface VolumeGroupInputs {
  device: GPUDevice
  rt: WebgpuPagesRuntime
  held: State
  program: Program
  pagedShadow: ReturnType<typeof pagedShadowOrStandIns>
  slotsBuffer: GPUBuffer
  valuesBuffer: GPUBuffer
  cache: GPUTexture
  slotsGpu: readonly ({ gpu: SparseVolumeFrameGpu } | undefined)[]
  giView?: GPUTextureView
  atlas?: ReturnType<ReturnType<typeof fogGraphMaps>['atlas']>
  velocity?: ReturnType<typeof velocityTargetOf>
  /** The holdout the volumes that hold out add to, where the program holds one (`liveShadingProgram`). */
  holdout?: VolumeHoldout
  taaStand: GPUBuffer
  fogRead: NonNullable<ReturnType<typeof fogReadOf>>
}

export type Textures = {
  cache?: GPUTexture
  read?: GPUTexture
  ambient?: GPUTexture
  existence?: GPUTexture
  /** The baked extinction, albedo and emission the passes read in place of the material. */
  baked?: readonly [GPUTexture, GPUTexture, GPUTexture]
  /** The buffer of the hierarchy of boxes the march of a program with boxes walks, and the lists and parameters a program that builds the adaptive map writes. */
  boxes?: GPUBuffer
  adaptiveVolumeShadow?: { list: GPUBuffer; params: GPUBuffer }
}

/** The bindings of the extra buffers of a program's variant: the stand-in where the hierarchy or the adaptive map's lists are not there this image. */
function variantEntries(c: VolumeGroupInputs, textures: Textures): GPUBindGroupEntry[] {
  const { program, held, device } = c
  if (program.variant === 'boxes') {
    const stand = bufferOf(held, device, 'boxes stand-in', 256, GPUBufferUsage.STORAGE)
    return [
      { binding: DENSITY_VOLUME_BINDING.boxes, resource: { buffer: textures.boxes ?? stand } },
    ]
  }
  if (program.variant === 'adaptiveVolumeShadow') {
    const list =
      textures.adaptiveVolumeShadow?.list ??
      bufferOf(
        held,
        device,
        'adaptive volume shadow map list stand-in',
        256,
        GPUBufferUsage.STORAGE,
      )
    const params =
      textures.adaptiveVolumeShadow?.params ??
      bufferOf(
        held,
        device,
        'adaptive volume shadow map parameters stand-in',
        ADAPTIVE_VOLUME_SHADOW_BUILD_PARAMS_BYTES,
        GPUBufferUsage.UNIFORM,
      )
    return [
      { binding: DENSITY_VOLUME_BINDING.adaptiveVolumeShadowList, resource: { buffer: list } },
      { binding: DENSITY_VOLUME_BINDING.adaptiveVolumeShadowParams, resource: { buffer: params } },
    ]
  }
  return []
}

/** The bindings of the lights' shadows (the paged shadow maps) and the engine's noise: what every pass reads of the scene. */
function sceneEntries(c: VolumeGroupInputs): GPUBindGroupEntry[] {
  const { rt, pagedShadow, device } = c
  return [
    { binding: DENSITY_VOLUME_BINDING.lights, resource: { buffer: rt.lights.buffer! } },
    { binding: DENSITY_VOLUME_BINDING.pageTable, resource: { buffer: pagedShadow.pageTable } },
    {
      binding: DENSITY_VOLUME_BINDING.projectionData,
      resource: { buffer: pagedShadow.projectionData },
    },
    { binding: DENSITY_VOLUME_BINDING.shadowUniforms, resource: { buffer: pagedShadow.uniforms } },
    { binding: DENSITY_VOLUME_BINDING.shadowPool, resource: { buffer: pagedShadow.pool } },
    { binding: DENSITY_VOLUME_BINDING.shadowView, resource: { buffer: pagedShadow.view } },
    { binding: DENSITY_VOLUME_BINDING.blueNoise, resource: noiseViewOn(device) },
  ]
}

/** The bindings of the sparse volumes' slots, the colour atlas of the graph's 2D textures, and the graph's values. */
function graphEntries(c: VolumeGroupInputs): GPUBindGroupEntry[] {
  const { held, slotsBuffer, valuesBuffer, slotsGpu, atlas } = c
  return [
    { binding: DENSITY_VOLUME_BINDING.svtSlots, resource: { buffer: slotsBuffer } },
    ...slotsGpu.flatMap((slot, k) => {
      const t = svtBindings(k)
      return [
        {
          binding: t.pageTable,
          resource: (slot?.gpu.pageTable ?? held.scene.standPages!).createView(),
        },
        { binding: t.tilesA, resource: (slot?.gpu.tiles[0] ?? held.scene.stand!).createView() },
        { binding: t.tilesB, resource: (slot?.gpu.tiles[1] ?? held.scene.stand!).createView() },
      ]
    }),
    { binding: DENSITY_VOLUME_BINDING.values, resource: { buffer: valuesBuffer } },
    ...(atlas
      ? [
          { binding: DENSITY_VOLUME_BINDING.atlasPool0, resource: atlas.views[0] },
          { binding: DENSITY_VOLUME_BINDING.atlasPool1, resource: atlas.views[1] },
          { binding: DENSITY_VOLUME_BINDING.atlasPool2, resource: atlas.views[2] },
          { binding: DENSITY_VOLUME_BINDING.atlasPages, resource: { buffer: atlas.pages } },
          { binding: DENSITY_VOLUME_BINDING.atlasSampler, resource: atlas.sampler },
        ]
      : []),
  ]
}

/** The bindings of what a pass writes or reads besides the images: the beer map, the velocity, the translucent light volume, the occlusion, the existence mask, the holdout. */
function sideEntries(
  c: VolumeGroupInputs,
  beer: BeerBind,
  textures: Textures,
): GPUBindGroupEntry[] {
  const { held, giView, velocity, taaStand, holdout } = c
  return [
    {
      binding: DENSITY_VOLUME_BINDING.giVolume,
      resource: giView ?? held.scene.stand!.createView(),
    },
    { binding: DENSITY_VOLUME_BINDING.shadow, resource: { buffer: beer.uniform } },
    { binding: DENSITY_VOLUME_BINDING.beerPrevious, resource: beer.previous },
    { binding: DENSITY_VOLUME_BINDING.beerOut, resource: beer.out },
    {
      binding: DENSITY_VOLUME_BINDING.velocity,
      resource: velocity?.view ?? held.scene.standVelocity!.createView(),
    },
    {
      binding: DENSITY_VOLUME_BINDING.taaView,
      resource: { buffer: velocity?.taaView ?? taaStand },
    },
    {
      binding: DENSITY_VOLUME_BINDING.ambient,
      resource: (textures.ambient ?? held.scene.stand!).createView(),
    },
    {
      binding: DENSITY_VOLUME_BINDING.existence,
      resource: (textures.existence ?? held.scene.stand!).createView(),
    },
    ...[
      DENSITY_VOLUME_BINDING.bakedExtinction,
      DENSITY_VOLUME_BINDING.bakedAlbedo,
      DENSITY_VOLUME_BINDING.bakedEmission,
    ].map((binding, i) => ({
      binding,
      resource: (textures.baked?.[i] ?? held.scene.stand!).createView(),
    })),
    ...(holdout ? [{ binding: DENSITY_VOLUME_BINDING.holdout, resource: holdout.view }] : []),
  ]
}

/** The bind group of one pass: the cache is written by one dispatch and read by the other, each binds the stand-in where it
 *  does not use it (`writing` binds it written). */
export function volumeGroup(
  c: VolumeGroupInputs,
  volumeBuffer: GPUBuffer,
  viewBuffer: GPUBuffer,
  images: readonly [GPUTexture, GPUTexture],
  writing: boolean,
  beer: BeerBind,
  /** The cache the pass writes in place of the volume's (the occlusion's or the mask's texture), the texture a pass of the mask reads
   *  in place of the cache, the occlusion the march reads and the existence mask the cache and the occlusion read; the stand-in where none. */
  textures: Textures = {},
) {
  const { rt, held, cache, device, fogRead } = c
  const view = { baseMipLevel: 0, mipLevelCount: 1 }
  return device.createBindGroup({
    label: 'Trillion3D density volume',
    layout: c.program.layout,
    entries: [
      ...sceneEntries(c),
      { binding: DENSITY_VOLUME_BINDING.volume, resource: { buffer: volumeBuffer } },
      { binding: DENSITY_VOLUME_BINDING.view, resource: { buffer: viewBuffer } },
      { binding: DENSITY_VOLUME_BINDING.depth, resource: rt.gpu.depthView! },
      {
        binding: DENSITY_VOLUME_BINDING.cacheOut,
        resource: (writing ? (textures.cache ?? cache) : held.scene.standOut!).createView(view),
      },
      {
        binding: DENSITY_VOLUME_BINDING.cacheIn,
        resource: (writing ? (textures.read ?? held.scene.stand!) : cache).createView(view),
      },
      { binding: DENSITY_VOLUME_BINDING.sampler, resource: held.scene.sampler! },
      { binding: DENSITY_VOLUME_BINDING.imageIn, resource: images[0].createView() },
      { binding: DENSITY_VOLUME_BINDING.imageOut, resource: images[1].createView() },
      ...graphEntries(c),
      ...sideEntries(c, beer, textures),
      ...fogReadBindEntries(DENSITY_VOLUME_FOG_BINDINGS, fogRead),
      ...variantEntries(c, textures),
    ],
  })
}
