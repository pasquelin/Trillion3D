import { checkGroup, checkLayout, checkPipelineLayout, checkPipelineShaders } from './bindRules.ts'
import {
  checkBuffer,
  checkClear,
  checkCopyBuffers,
  checkCopyTextures,
  checkResolve,
  checkTextureBufferCopy,
  checkTextureWrite,
  checkWriteBuffer,
} from './bufferRules.ts'
import type { Features } from './formats.ts'
import { bytesOf } from './globals.ts'
import { checkAttachment, checkTexture, checkView } from './textureRules.ts'
import { buffers, known, remember, resolve, samplers, textures, views } from './kitMade.ts'
import { descriptorTaker, taking } from './takenArgs.ts'
import { refusedBy } from '../gpuErrors.ts'
import { noteGpuSite } from '../gpuSites.ts'
import {
  checkColorTargets,
  checkComputePipelineLimits,
  checkRenderPipelineLimits,
} from './pipelineRules.ts'

/**
 * The validation the kit's device applies (`fakeDevice`, through `asWebgpuDevice`), in this one
 * place: each creation, write and encoded copy is checked by WebGPU's rules (`textureRules.ts`,
 * `bufferRules.ts`, `bindRules.ts`) before the device records it, and refused with an error naming
 * the rule where a real device would raise a validation error or be lost, and filed against the running test, which fails for
 * one it did not say it provokes (`../gpuErrors.ts`). What the kit makes is remembered (`kitMade.ts`), so a view,
 * a group or a copy is checked against the resources it names; a test's own object is not checked.
 * Each check reads the arguments as the device took them: the take wraps it (`takenArgs.ts`) —
 * `asWebgpuDevice`'s for a creation, this file's for the queue, an encoder and a view.
 */

const validated = new WeakSet<object>()

type Method = (...args: never[]) => unknown
type Owner = Record<string, unknown>
/** A copy's texture side, buffer side and extent, and a write's bytes, as WebGPU types them. */
type TextureAt = GPUTexelCopyTextureInfo
type BufferAt = GPUTexelCopyBufferInfo
type Extent = GPUExtent3DStrict
type Bytes = GPUAllowSharedBufferSource
/** A device's limits as the kit reads them at a call. */
type Limits = Record<string, number> | undefined
/** A view's descriptor as the device takes it, before its check. */
const takenView = descriptorTaker('createView')

/** Replaces `owner[name]`, when it has one, by the same call checked first, the call's arguments
 *  typed by `check`, a refusal filed against the running test (`refusedBy`); `after` is given what
 *  it made and what the check returned. */
function guard<A extends unknown[], C>(
  owner: Owner,
  name: string,
  check: (...args: A) => C,
  after?: (made: unknown, checked: C) => void,
) {
  const make = owner[name] as ((this: unknown, ...args: A) => unknown) | undefined
  if (typeof make !== 'function') return
  owner[name] = function (this: unknown, ...args: A) {
    const checked = refusedBy(() => check(...args))
    const made = make.apply(this, args)
    after?.(made, checked)
    return made
  }
}

/** Checks every copy and attachment `encoder` takes, on its arguments as the device took them, its
 *  passes' colour targets against `limits`. */
function guardEncoder(encoder: Owner, features: Features, limits: () => Limits) {
  // Both overloads read as one, `(from, to, size?)` and `(from, fromOffset, to, toOffset, size?)`:
  // a size the second leaves out reaches the rule unchecked.
  guard(
    encoder,
    'copyBufferToBuffer',
    (from: GPUBuffer, a: GPUBuffer | number, b?: GPUBuffer | number, c?: number, d?: number) => {
      const [fromOffset, to, toOffset, size] = (
        typeof a === 'number' ? [a, b, c, d] : [0, a, 0, b ?? known(buffers, from)?.size ?? 0]
      ) as [number, GPUBuffer | number | undefined, number, number]
      checkCopyBuffers(known(buffers, from), fromOffset, known(buffers, to), toOffset, size)
    },
  )
  guard(encoder, 'clearBuffer', (buffer: GPUBuffer, offset?: number, size?: number) =>
    checkClear(known(buffers, buffer), offset ?? 0, size),
  )
  guard(encoder, 'copyTextureToBuffer', (source: TextureAt, destination: BufferAt, size: Extent) =>
    checkTextureBufferCopy(
      known(textures, source?.texture),
      known(buffers, destination?.buffer),
      destination ?? {},
      size,
      true,
    ),
  )
  guard(encoder, 'copyBufferToTexture', (source: BufferAt, destination: TextureAt, size: Extent) =>
    checkTextureBufferCopy(
      known(textures, destination?.texture),
      known(buffers, source?.buffer),
      source ?? {},
      size,
      false,
    ),
  )
  guard(encoder, 'copyTextureToTexture', (from: TextureAt, to: TextureAt, size: Extent) =>
    checkCopyTextures(from, to, size, known(textures, from?.texture), known(textures, to?.texture)),
  )
  guard(
    encoder,
    'resolveQuerySet',
    (set: GPUQuerySet, first: number, count: number, destination: GPUBuffer, offset: number) =>
      checkResolve(set, first, count, known(buffers, destination), offset),
  )
  guard(encoder, 'beginRenderPass', (descriptor?: GPURenderPassDescriptor) => {
    const colours = [...(descriptor?.colorAttachments ?? [])].map((color) => color?.view)
    for (const view of [...colours, descriptor?.depthStencilAttachment?.view]) {
      const info = known(views, view)
      if (info) checkAttachment(info, features)
    }
    // A view the kit did not make holds no format it knows: no byte of it is counted.
    const formats = colours.map(
      (view) => known(views, view)?.format as GPUTextureFormat | undefined,
    )
    checkColorTargets('[RenderPass]', formats, limits())
  })
  taking(encoder)
}

/**
 * Makes `device` — a kit device's members, before they are handed out — validate as WebGPU does:
 * its limits and features are read from it at each call. Applied once per device.
 */
export function validating<T extends object>(device: T): T {
  if (validated.has(device)) return device
  validated.add(device)
  const owner = device as Owner
  // Read at each call: a test may grant its device a feature after making it.
  const features: Features = {
    has: (name) => !!(owner.features as Features | undefined)?.has?.(name),
  }
  const limits = () => owner.limits as Limits
  guard(owner, 'createBuffer', checkBuffer, (made, info) => remember(buffers, made, info))
  guard(
    owner,
    'createTexture',
    (descriptor: GPUTextureDescriptor) => checkTexture(descriptor, features),
    (made, info) => {
      remember(textures, made, info)
      const texture = made as Owner | undefined
      const view = texture?.createView as Method | undefined
      if (typeof view !== 'function') return
      texture!.createView = (descriptor?: GPUTextureViewDescriptor) => {
        const taken = takenView(descriptor)
        const viewInfo = refusedBy(() => checkView(info, taken, features))
        const result = (view as (d?: GPUTextureViewDescriptor) => object).call(texture, taken)
        remember(views, result, viewInfo)
        return result
      }
    },
  )
  guard(
    owner,
    'createSampler',
    () => {},
    (made) => {
      if (made && typeof made === 'object') samplers.add(made)
    },
  )
  guard(owner, 'createBindGroupLayout', (d: GPUBindGroupLayoutDescriptor) =>
    checkLayout(d, limits(), features),
  )
  // Each noted where a run lists what the suite builds (`../gpuSites.ts`).
  guard(owner, 'createPipelineLayout', (d: GPUPipelineLayoutDescriptor) => {
    noteGpuSite(limits())
    checkPipelineLayout(d, limits())
  })
  for (const name of ['createRenderPipeline', 'createRenderPipelineAsync'])
    guard(owner, name, (d: Parameters<typeof checkRenderPipelineLimits>[0]) => {
      noteGpuSite(limits())
      checkPipelineShaders(d, limits())
      checkRenderPipelineLimits(d, limits())
    })
  for (const name of ['createComputePipeline', 'createComputePipelineAsync'])
    guard(owner, name, (d: Parameters<typeof checkComputePipelineLimits>[0]) => {
      noteGpuSite(limits())
      checkPipelineShaders(d, limits())
      checkComputePipelineLimits(d, limits())
    })
  guard(owner, 'createRenderBundleEncoder', (d: GPURenderBundleEncoderDescriptor) =>
    checkColorTargets('[RenderBundleEncoder]', [...d.colorFormats], limits()),
  )
  guard(owner, 'createBindGroup', (d: GPUBindGroupDescriptor) =>
    checkGroup(d, resolve, limits(), features),
  )
  guard(
    owner,
    'createCommandEncoder',
    () => {},
    (made) => made && guardEncoder(made as Owner, features, limits),
  )
  const queue = owner.queue as Owner | undefined
  if (queue && !validated.has(queue)) {
    validated.add(queue)
    guard(
      queue,
      'writeBuffer',
      (buffer: GPUBuffer, offset: number, data: Bytes, from?: number, size?: number) =>
        checkWriteBuffer(known(buffers, buffer), offset, bytesOf(data, from, size).byteLength),
    )
    guard(queue, 'writeTexture', (destination: TextureAt) =>
      checkTextureWrite(known(textures, destination?.texture)),
    )
    guard(
      queue,
      'copyExternalImageToTexture',
      (_source: GPUCopyExternalImageSourceInfo, destination: GPUCopyExternalImageDestInfo) =>
        checkTextureWrite(known(textures, destination?.texture), true),
    )
    taking(queue)
  }
  return device
}
