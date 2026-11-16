import type { DensityVolumeField } from '../../../../sdk-core/src/contracts/densityVolumeOptions.ts'
import { BEER_MAP_UNIFORM_BYTES, type ShadowLight } from './beerShadowMapGpu.ts'
import { ADAPTIVE_VOLUME_SHADOW_BUILD_PARAMS_BYTES } from './liveShadingAdaptiveVolumeShadowWgsl.ts'
import { bufferOf, type State } from './liveShadingState.ts'
import {
  ADAPTIVE_VOLUME_SHADOW_BLOCK_ALIGN,
  adaptiveVolumeShadowBlockLayout,
  adaptiveVolumeShadowListBytes,
} from './volumetricShadow/adaptiveVolumeShadowBlockPlan.ts'
import {
  encodeCombineVolumetricShadowMaps,
  encodeCompressVolumetricShadowMap,
} from './volumetricShadow/volumetricShadowEncode.ts'
import { volumetricShadowPassesOf } from './volumetricShadow/volumetricShadowPasses.ts'
import { VG_PARAMS_STRIDE } from './voxelGrid/gridPasses.ts'
import { wordViews } from '../../gpu/core/wordViews.ts'
import { writeChanged } from '../../gpu/core/writeChanged.ts'
import { alignUp, ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'

type Settings = (field: DensityVolumeField) => number

/** The precision word an adaptive map's block carries in its header, where a beer map's is 0 (16 bits) or 1 (32): the read tells them apart by it. */
export const ADAPTIVE_VOLUME_SHADOW_BLOCK_MARK = 2

/** What the adaptive maps of a frame are made of, from the settings: at least two samples a texel (the list ends with a sample of its own). */
export const adaptiveVolumeShadowSettingsOf = (settings: Settings) => ({
  maxSampleCount: Math.max(settings('densityVolumesShadowsMaxSampleCount'), 2),
  compress: !!settings('densityVolumesShadowsUseAdaptiveVolumeShadowCompression'),
  absoluteError: settings('densityVolumesShadowsAbsoluteErrorThreshold'),
  relativeError: settings('densityVolumesShadowsRelativeErrorThreshold'),
})

/** The words before the first block of the pack, `top` the highest slice: the count of slices and the offset of each, padded to the alignment. */
const headerWordsOf = (top: number) =>
  alignUp(2 + Math.max(top, 0), ADAPTIVE_VOLUME_SHADOW_BLOCK_ALIGN)

type Scene = {
  held: State
  device: GPUDevice
  encoder: GPUCommandEncoder
  settings: Settings
  resolution: number
  lights: readonly ShadowLight[]
  built: Map<number, number>
}

/** Read at the call, never at load: node has no GPU globals. */
const STORAGE = () => GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
const UNIFORM = () => GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST

/** The words of the parameters (`AdaptiveVolumeShadowBuildParams`) the lights' builds bind, filled from the settings at each build. */
const adaptiveVolumeShadowParams = wordViews(
  new ArrayBuffer(ADAPTIVE_VOLUME_SHADOW_BUILD_PARAMS_BYTES),
)

/** The keys in `held` of the buffers of the light of rank `rank` — its three lists, its combine's and its compress's uniforms —, made once a rank. */
const LIGHT_KEYS: { lists: readonly string[]; combine: string; compress: string }[] = []
const keysOf = (rank: number) =>
  (LIGHT_KEYS[rank] ??= {
    lists: [
      `adaptiveVolumeShadow ${rank} list 0`,
      `adaptiveVolumeShadow ${rank} list 1`,
      `adaptiveVolumeShadow ${rank} list 2`,
    ],
    combine: `adaptiveVolumeShadow ${rank} combine`,
    compress: `adaptiveVolumeShadow ${rank} compress`,
  })

/** The list `k` of a light's map (the volumes' so far in 0 or 1, the one just rendered in 2), `bytes` long. */
const listOf = (c: Scene, rank: number, k: number, bytes: number) =>
  bufferOf(c.held, c.device, keysOf(rank).lists[k], bytes, STORAGE())

/**
 * One volume's turn at the adaptive map of every light (RenderVolumetricShadowMapForLightWithLiveShadingCS, then CombineVolumetricShadowMap,
 *): the volume's lists are rendered, and, past the first volume, combined with the lists
 * of the volumes before it. Three lists alternate for a light: the volumes' so far, the one just rendered, the combination. The lights bind one
 * buffer of the parameters, sent where its words changed (`writeChanged`). `bindFor` gives the group of the render pass for the lists and the
 * parameters, and the light's uniform.
 */
export function encodeAdaptiveVolumeShadowBuild(
  c: Scene & {
    pipeline: GPUComputePipeline
    uniformOf(rank: number): GPUBuffer
    bindFor(
      adaptiveVolumeShadow: { list: GPUBuffer; params: GPUBuffer },
      uniform: GPUBuffer,
    ): GPUBindGroup
  },
) {
  const { held, device, encoder, resolution } = c
  const settings = adaptiveVolumeShadowSettingsOf(c.settings)
  // The passes are asked at every build, with a light or none (the first of a device makes them);
  // a build without a light writes nothing.
  const passes = volumetricShadowPassesOf(device, 'rgba16float')
  if (!c.lights.length) return
  adaptiveVolumeShadowParams.i[0] = settings.maxSampleCount
  adaptiveVolumeShadowParams.i[1] = settings.compress ? 1 : 0
  adaptiveVolumeShadowParams.f[2] = settings.absoluteError
  adaptiveVolumeShadowParams.f[3] = settings.relativeError
  const params = bufferOf(
    held,
    device,
    'adaptive volume shadow map parameters',
    ADAPTIVE_VOLUME_SHADOW_BUILD_PARAMS_BYTES,
    UNIFORM(),
  )
  writeChanged(device, params, adaptiveVolumeShadowParams.u, 0, adaptiveVolumeShadowParams.u.length)
  for (const light of c.lights) {
    const bytes = adaptiveVolumeShadowListBytes(resolution, light.faces, settings.maxSampleCount)
    const first = listOf(c, light.rank, 0, bytes),
      second = listOf(c, light.rank, 1, bytes),
      rendered = listOf(c, light.rank, 2, bytes)
    const done = c.built.get(light.rank) ?? 0
    const pass = encoder.beginComputePass({
      label: 'Trillion3D density volume adaptive shadow map',
    })
    pass.setPipeline(c.pipeline)
    pass.setBindGroup(
      0,
      c.bindFor({ list: done === 0 ? first : rendered, params }, c.uniformOf(light.rank)),
    )
    pass.dispatchWorkgroups(ceilDiv(resolution, 8), ceilDiv(resolution, 8), light.faces)
    pass.end()
    if (done > 0)
      encodeCombineVolumetricShadowMaps({
        device,
        encoder,
        passes,
        resolution: [resolution, resolution],
        faces: light.faces,
        ...settings,
        listA: done % 2 ? first : second,
        listB: rendered,
        combined: done % 2 ? second : first,
        uniform: bufferOf(held, device, keysOf(light.rank).combine, VG_PARAMS_STRIDE, UNIFORM()),
      })
    c.built.set(light.rank, done + 1)
  }
}

/**
 * The adaptive maps the builds left, compressed (CompressVolumetricShadowMap, `:3118`) straight into the buffer the lit passes read: per light, a
 * block of the shadow struct's header, then its indirection entries and its atlas (`adaptiveVolumeShadowBlockLayout`), the blocks starting at multiples of 64 words
 * so that a pass can bind the slices. Gives the buffer, none where no light has a map.
 */
export function packAdaptiveVolumeShadowMaps(c: Scene & { uniformOf(rank: number): GPUBuffer }) {
  const { held, device, encoder, resolution } = c
  const lights = c.lights.filter((light) => c.built.get(light.rank))
  if (!lights.length) return undefined
  const settings = adaptiveVolumeShadowSettingsOf(c.settings)
  const passes = volumetricShadowPassesOf(device, 'rgba16float')
  const top = maxOf(lights.map((l) => l.slice))
  const header = new Uint32Array(headerWordsOf(top))
  header[0] = top + 1
  let at = header.length
  const placed = lights.map((light) => {
    const layout = adaptiveVolumeShadowBlockLayout(resolution, light.faces, settings.maxSampleCount)
    header[1 + light.slice] = at
    at += layout.words
    return { light, layout, block: at - layout.words }
  })
  const packed = bufferOf(held, device, 'adaptive volume shadow map pack', at * 4, STORAGE())
  device.queue.writeBuffer(packed, 0, header)
  const allocator = bufferOf(
    held,
    device,
    'adaptive volume shadow map compress allocator',
    4,
    STORAGE(),
  )
  for (const { light, layout, block } of placed) {
    encoder.copyBufferToBuffer(
      c.uniformOf(light.rank),
      0,
      packed,
      block * 4,
      BEER_MAP_UNIFORM_BYTES,
    )
    encodeCompressVolumetricShadowMap({
      device,
      encoder,
      passes,
      resolution: [resolution, resolution],
      faces: light.faces,
      maxSampleCount: settings.maxSampleCount,
      lists: listOf(
        c,
        light.rank,
        ((c.built.get(light.rank) ?? 1) - 1) % 2,
        adaptiveVolumeShadowListBytes(resolution, light.faces, settings.maxSampleCount),
      ),
      allocator,
      indirection: { buffer: packed, offset: (block + 64) * 4, size: layout.indirectionBytes },
      atlas: { buffer: packed, offset: (block + layout.atlasStart) * 4, size: layout.atlasBytes },
      uniform: bufferOf(held, device, keysOf(light.rank).compress, VG_PARAMS_STRIDE, UNIFORM()),
    })
  }
  return packed
}
