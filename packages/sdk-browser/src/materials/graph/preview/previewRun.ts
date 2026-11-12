import { linearToSrgb8 } from '../../../../../math/src/color/color.ts'
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import type { CallGraph } from '../../../../../sdk-core/src/world/material/graph/calls.ts'
import type { Pin } from '../../../../../sdk-core/src/world/material/graph/graph.ts'
import { graphError } from '../../../../../sdk-core/src/world/material/graph/valueType.ts'
import type { Texture } from '../../../../../sdk-core/src/world/texture/texture.ts'
import { buildComputePipeline } from '../../../lighting/deferred/fullscreen.ts'
import { noteCreated, releasePipelines } from '../../../gpu/core/pipelineCache.ts'
import { readGpuBuffer } from '../../../gpu/core/readback.ts'
import { gpuOf } from '../../../api/capability/capabilities.ts'
import { createTileScratch, type TileScratch } from '../../virtual/scratch.ts'
import { prepareHostReductions } from '../../texture/mips.ts'
import type { PoolEncoding } from '../../texture/blockFormats.ts'
import { pictureSize } from '../../texture/imageExtent.ts'
import type { CompiledGraph } from '../compile.ts'
import {
  PREVIEW_BINDING,
  PREVIEW_TEXTURES,
  previewProgram,
  type PreviewProgram,
} from './previewProgram.ts'

/** A node's preview: its pixels, top row first, as display bytes and as the values computed. */
export interface GraphNodePreview {
  /** The width of the preview, in pixels. */
  readonly width: number
  /** The height of the preview, in pixels. */
  readonly height: number
  /** Four bytes a pixel: the value's red, green and blue encoded sRGB, held to [0, 1], alpha
   *  255. */
  readonly data: Uint8Array
  /** Four numbers a pixel: the value as computed, in linear light, alpha 1. */
  readonly values: Float32Array
}

/** How a preview is drawn. */
export interface GraphNodePreviewOptions {
  /** The width in pixels: 64 by default, 1 to 2048. */
  readonly width?: number
  /** The height in pixels: 64 by default, 1 to 2048. */
  readonly height?: number
  /** The seconds the time nodes read: 0 by default. */
  readonly time?: number
  /** The device to draw on: one opened for the previews, once, where none is given. */
  readonly device?: GPUDevice
}

/** The sides a preview takes by default, and at most. */
const PREVIEW_SIDE = 64
const PREVIEW_MOST = 2048

/** The device the previews open, once: one adapter of the page's WebGPU (`gpuOf`), no world. */
let opened: Promise<GPUDevice> | undefined
async function openDevice() {
  const gpu = gpuOf({})
  if (!gpu) throw new Error('WEBGPU_UNAVAILABLE: this page offers no WebGPU')
  const adapter = await gpu.requestAdapter()
  if (!adapter) throw new Error('WEBGPU_UNAVAILABLE: no GPU adapter was found')
  const device = await adapter.requestDevice({ label: 'Trillion3D graph previews' })
  // A device lost is opened again by the next preview.
  void device.lost.then(() => (opened = undefined))
  return device
}
const deviceOf = (given?: GPUDevice) =>
  given
    ? Promise.resolve(given)
    : (opened ??= openDevice().catch((error: unknown) => {
        opened = undefined
        throw error
      }))

/** What owns the pipelines of each preview's program on the device's cache (`cachedBuild`): they go
 *  with the program — which `compileGraph` keeps while it is asked, an editor making one at each
 *  edit —, never kept for the device's life. */
const owners = new WeakMap<CompiledGraph, object>()
const programGone = new FinalizationRegistry<object>((owner) => releasePipelines(owner))
function ownerOf(compiled: CompiledGraph) {
  let owner = owners.get(compiled)
  if (!owner) {
    owners.set(compiled, (owner = {}))
    programGone.register(compiled, owner)
  }
  return owner
}

/** The pipeline of `program` on `device`: its module noted by its content, the pipeline the device
 *  keeps for it found, or built once (`cachedBuild`) — a node previewed again compiles nothing —,
 *  owned by its program (`ownerOf`). */
function pipelineOf(device: GPUDevice, program: PreviewProgram) {
  const descriptor = { label: 'Trillion3D graph preview', code: program.code }
  const module = device.createShaderModule(descriptor)
  noteCreated('createShaderModule', descriptor, module)
  return buildComputePipeline(
    device,
    { layout: 'auto', compute: { module, entryPoint: 'previewMain' } },
    ownerOf(program.compiled),
  )
}

/** The format a texture is read in: its colours decoded from sRGB, a data texture as stored. */
const formatOf = (texture: Texture): GPUTextureFormat =>
  texture.colorSpace === 'srgb' ? 'rgba8unorm-srgb' : 'rgba8unorm'

/** The working textures a preview binds, each with its mips, and their views and samplers; the
 *  ranks past them read a blank texture. */
async function bindTextures(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  textures: readonly Texture[],
) {
  const formats = {
    formatOf: (kind: string) => (kind === 'color' ? 'rgba8unorm-srgb' : 'rgba8unorm'),
  }
  await prepareHostReductions(device, formats as unknown as PoolEncoding, ['color', 'data'])
  const made: TileScratch[] = textures.map((map) => {
    const [width, height] = pictureSize(map.image)
    return createTileScratch(device, {
      map,
      width,
      height,
      format: formatOf(map),
      errorCode:
        map.colorSpace === 'srgb'
          ? 'MATERIAL_COLOR_TEXTURE_UNAVAILABLE'
          : 'MATERIAL_DATA_TEXTURE_UNAVAILABLE',
    })
  })
  for (const scratch of made) scratch.reduce(encoder)
  const blank = device.createTexture({
    size: [1, 1],
    format: 'rgba8unorm',
    usage: GPUTextureUsage.TEXTURE_BINDING,
  })
  const entries: GPUBindGroupEntry[] = []
  for (let at = 0; at < PREVIEW_TEXTURES; at++) {
    const map = textures[at]
    const view = map
      ? made[at].texture.createView({
          format: formatOf(map),
          usage: GPUTextureUsage.TEXTURE_BINDING,
        })
      : blank.createView()
    entries.push({ binding: PREVIEW_BINDING.texture + at, resource: view })
    entries.push({ binding: PREVIEW_BINDING.sampler + at, resource: samplerOf(device, map) })
  }
  const release = () => {
    for (const scratch of made) scratch.destroy()
    blank.destroy()
  }
  return { entries, release }
}

/** The sampler of `map`: its addressing and its filters. */
function samplerOf(device: GPUDevice, map: Texture | undefined): GPUSampler {
  const address = (wrap: string | undefined): GPUAddressMode =>
    wrap === 'clamp' ? 'clamp-to-edge' : wrap === 'mirror' ? 'mirror-repeat' : 'repeat'
  const nearest = (filter: string | undefined) => !!filter?.startsWith('nearest')
  return device.createSampler({
    addressModeU: address(map?.wrapS),
    addressModeV: address(map?.wrapT),
    magFilter: nearest(map?.magFilter) ? 'nearest' : 'linear',
    minFilter: nearest(map?.minFilter) ? 'nearest' : 'linear',
    mipmapFilter: map?.minFilter?.endsWith('MipNearest') ? 'nearest' : 'linear',
  })
}

/** The display bytes of linear values: red, green and blue encoded sRGB, alpha opaque. */
export function displayBytes(values: Float32Array) {
  const data = new Uint8Array(values.length)
  for (let at = 0; at < values.length; at += 4) {
    for (let c = 0; c < 3; c++) data[at + c] = linearToSrgb8(values[at + c])
    data[at + 3] = 255
  }
  return data
}

/** A side of a preview, checked. */
function sideOf(side: number | undefined) {
  const value = side ?? PREVIEW_SIDE
  if (!Number.isInteger(value) || value < 1 || value > PREVIEW_MOST)
    throw graphError(`a preview is 1 to ${PREVIEW_MOST} pixels a side`, { side })
  return value
}

/**
 * A PREVIEW OF ONE NODE OF A GRAPH, with no world (`previewProgram`): the node's value at each
 * pixel of a unit square, computed on a device of the previews' own — one adapter opened once, or
 * the one given — in one compute pass, and read back through the device's capture ring
 * (`readGpuBuffer`). Its program is compiled once a node and shape (`compileGraph`), its pipeline
 * once a device and program (`cachedBuild`), let go with the program; its textures are sent with
 * their mips for the preview alone and let go once it is read, as are its buffers. The code of the
 * `graphPreview` family (`../../../session/host/families.ts`), fetched by the first preview.
 */
export async function previewGraphNode(
  graph: CallGraph,
  pin: Pin,
  options: GraphNodePreviewOptions = {},
): Promise<GraphNodePreview> {
  const width = sideOf(options.width),
    height = sideOf(options.height)
  const program = previewProgram(graph, pin)
  const device = await deviceOf(options.device)
  const pipeline = await pipelineOf(device, program)
  const bytes = width * height * 16
  const usage = GPUBufferUsage
  const buffer = (size: number, use: number) => device.createBuffer({ size, usage: use })
  const out = buffer(bytes, usage.STORAGE | usage.COPY_SRC)
  const frame = buffer(16, usage.UNIFORM | usage.COPY_DST)
  const values = buffer(program.values.byteLength, usage.STORAGE | usage.COPY_DST)
  const time = options.time ?? 0
  device.queue.writeBuffer(frame, 0, new Uint32Array([width, height]))
  device.queue.writeBuffer(frame, 8, new Float32Array([time, time]))
  device.queue.writeBuffer(values, 0, program.values)
  const encoder = device.createCommandEncoder({ label: 'Trillion3D graph preview' })
  const textures = program.compiled.uses.textures
    ? await bindTextures(device, encoder, program.textures)
    : { entries: [], release() {} }
  const group = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: PREVIEW_BINDING.out, resource: { buffer: out } },
      { binding: PREVIEW_BINDING.frame, resource: { buffer: frame } },
      { binding: PREVIEW_BINDING.values, resource: { buffer: values } },
      ...textures.entries,
    ],
  })
  const pass = encoder.beginComputePass({ label: 'Trillion3D graph preview' })
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, group)
  pass.dispatchWorkgroups(ceilDiv(width, 8), ceilDiv(height, 8))
  pass.end()
  device.queue.submit([encoder.finish()])
  try {
    // Read back through the device's capture ring (`readGpuBuffer`): no staging buffer of its own.
    const read = (await readGpuBuffer(device, out, bytes))!
    const computed = new Float32Array(read.buffer, read.byteOffset, bytes / 4)
    return { width, height, values: computed, data: displayBytes(computed) }
  } finally {
    for (const held of [out, frame, values]) held.destroy()
    textures.release()
  }
}
