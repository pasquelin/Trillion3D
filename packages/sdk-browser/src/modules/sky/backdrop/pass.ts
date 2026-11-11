import { DEPTH_COMPARE_OR_EQUAL } from '../../../camera/depthConvention.ts'
import { DEPTH_FORMAT, HDR_FORMAT } from '../../../scene/targetFormats.ts'
import {
  computeSamplerEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../../gpu/core/computeBindings.ts'
import { oncePerDevice } from '../../../gpu/core/oncePerDevice.ts'
import { retire } from '../../../gpu/core/frameRetire.ts'
import { drawFullscreenTriangle } from '../../../gpu/shader/fullscreenTriangle.ts'
import { fullscreenDescriptor, preparedPipeline } from '../../../lighting/deferred/fullscreen.ts'
import { BACKDROP_CODE, BACKDROP_ENTRY, BACKDROP_LAYOUT } from './backdropWgsl.ts'
import { backdropSampler } from './sampler.ts'
import { uniformSlots, type UniformSlots } from '../../../session/memory/pools.ts'

const FRAGMENT = 2

/** The layout and the pipeline of the pass, asked once a device, off the frame: at the far plane,
 *  tested against the scene's depth, writing none. Asked as soon as a backdrop appears
 *  (`prepareBackdropPass`), compiled while its picture goes up. */
const backdropPipeline = oncePerDevice((device: GPUDevice) => {
  const layout = device.createBindGroupLayout({
    label: 'Trillion3D backdrop',
    entries: [
      computeUniformEntry(0, { hasDynamicOffset: true }, FRAGMENT),
      computeTextureEntry(1, 'float', '2d', FRAGMENT),
      computeSamplerEntry(2, 'filtering', FRAGMENT),
    ],
  })
  const module = device.createShaderModule({ label: 'Trillion3D backdrop', code: BACKDROP_CODE })
  const colour = [{ format: HDR_FORMAT }]
  const pipeline = preparedPipeline(device, {
    ...fullscreenDescriptor(device, module, layout, BACKDROP_ENTRY, colour, 'Trillion3D backdrop'),
    depthStencil: {
      format: DEPTH_FORMAT,
      depthWriteEnabled: false,
      depthCompare: DEPTH_COMPARE_OR_EQUAL,
    },
  }).ask()
  return { layout, pipeline }
})

/** The pass's program asked on `device`: compiled off the frame, before the first image draws. */
export const prepareBackdropPass = (device: GPUDevice) => void backdropPipeline(device)

/** What one image of the pass is drawn with: the view's inverse matrix and eye, the picture and
 *  how it is shown, the targets. Its holder fills one again for each draw. */
export interface BackdropDraw {
  inverseViewProj: ArrayLike<number>
  /** The eye, scene metres, and whether the view is a perspective one. */
  eye: ArrayLike<number>
  perspective: boolean
  /** The picture's view, read in linear light, its whole chain. */
  picture: GPUTextureView
  /** The sine and the cosine of its turn about the up axis. */
  turn: readonly [number, number]
  /** Intensity × the image's pre-exposure, and the most a channel is written. */
  scale: number
  most: number
  /** The targets: the lit image, the scene's depth, and the size of the image drawn in them. */
  hdr: GPUTextureView
  depth: GPUTextureView
  size: readonly [number, number]
  /** The frame it is drawn in: the slots of the frame before are written again from the first. */
  frame: number
}

/** What the pass keeps a runtime: its blocks' buffer, one slot a draw of a frame — every lit view
 *  of a frame and every face of a captured scene draws before the submit that reads them, and a
 *  `writeBuffer` lands before it: one block would hold the last draw's alone —, the slots taken in
 *  the frame, the words a block is written from, and its group with the picture it was made for. */
export interface BackdropHolds {
  buffer?: GPUBuffer
  slots?: UniformSlots
  frame: number
  taken: number
  readonly words: Float32Array<ArrayBuffer>
  group?: { readonly for: GPUTextureView; readonly buffer: GPUBuffer; readonly group: GPUBindGroup }
}

export const backdropHolds = (): BackdropHolds => ({
  frame: -1,
  taken: 0,
  words: new Float32Array(BACKDROP_LAYOUT.words),
})

/** The dynamic offset of the slot of the next draw of `frame` in `holds.buffer` (an array the slots
 *  keep), the buffer grown to twice the slots where they are all taken (the old one retired after
 *  the frame's submit). */
function nextSlot(device: GPUDevice, holds: BackdropHolds, frame: number) {
  if (holds.frame !== frame) holds.taken = 0
  holds.frame = frame
  const slot = holds.taken++
  if (!holds.buffer || !holds.slots || slot >= holds.slots.count) {
    if (holds.buffer) retire(device, holds.buffer)
    holds.slots = uniformSlots(device.limits, Math.max(4, slot * 2), BACKDROP_LAYOUT.words)
    holds.buffer = device.createBuffer({
      label: 'Trillion3D backdrop',
      size: holds.slots.bytes,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    })
  }
  return holds.slots.offset(slot)
}

/** The four words of a block's `vec4f` at `at`. */
function writeVec4(words: Float32Array, at: number, x: number, y: number, z: number, w: number) {
  words[at] = x
  words[at + 1] = y
  words[at + 2] = z
  words[at + 3] = w
}

/** The block of `draw`, written into the words. */
function writeBackdropBlock(words: Float32Array, draw: BackdropDraw) {
  const { at } = BACKDROP_LAYOUT,
    { eye, turn, size } = draw
  words.set(draw.inverseViewProj, at.inverseViewProj)
  writeVec4(words, at.eye, eye[0]!, eye[1]!, eye[2]!, draw.perspective ? 1 : 0)
  writeVec4(words, at.turn, turn[0], turn[1], draw.scale, draw.most)
  writeVec4(words, at.size, size[0], size[1], 0, 0)
}

const descriptor: GPURenderPassDescriptor & {
  colorAttachments: GPURenderPassColorAttachment[]
  depthStencilAttachment: GPURenderPassDepthStencilAttachment
} = {
  label: 'Trillion3D backdrop',
  colorAttachments: [
    { view: undefined as unknown as GPUTextureView, loadOp: 'load', storeOp: 'store' },
  ],
  depthStencilAttachment: { view: undefined as unknown as GPUTextureView, depthReadOnly: true },
}

/**
 * The backdrop drawn into the lit image of `draw` on `encoder`: one triangle over the image's
 * pixels, where no surface is. Whether it was drawn: not while its pipeline compiles.
 */
export function encodeBackdropPass(
  device: GPUDevice,
  holds: BackdropHolds,
  encoder: GPUCommandEncoder,
  draw: BackdropDraw,
) {
  const made = backdropPipeline(device)
  const pipeline = made.pipeline.get()
  if (!pipeline) return false
  const offset = nextSlot(device, holds, draw.frame),
    buffer = holds.buffer!
  writeBackdropBlock(holds.words, draw)
  device.queue.writeBuffer(buffer, offset[0]!, holds.words)
  if (holds.group?.for !== draw.picture || holds.group.buffer !== buffer)
    holds.group = {
      for: draw.picture,
      buffer,
      group: device.createBindGroup({
        layout: made.layout,
        entries: [
          { binding: 0, resource: { buffer, size: BACKDROP_LAYOUT.words * 4 } },
          { binding: 1, resource: draw.picture },
          { binding: 2, resource: backdropSampler(device) },
        ],
      }),
    }
  descriptor.colorAttachments[0]!.view = draw.hdr
  descriptor.depthStencilAttachment.view = draw.depth
  const { size } = draw
  drawFullscreenTriangle(encoder, descriptor, pipeline, holds.group.group, size[0], size[1], offset)
  return true
}

/** Gives back what the pass holds. */
export function releaseBackdropPass(device: GPUDevice, holds: BackdropHolds) {
  if (holds.buffer) retire(device, holds.buffer)
  holds.buffer = holds.slots = holds.group = undefined
}
