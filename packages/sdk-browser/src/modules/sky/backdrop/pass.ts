import { DEPTH_COMPARE_OR_EQUAL } from '../../../camera/depthConvention.ts'
import { DEPTH_FORMAT, FEEDBACK_FORMAT, HDR_FORMAT } from '../../../scene/targetFormats.ts'
import {
  computeSamplerEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../../gpu/core/computeBindings.ts'
import { putVec4 } from '../../../gpu/core/fieldLayout.ts'
import { oncePerDevice, oncePerDeviceKey } from '../../../gpu/core/oncePerDevice.ts'
import { retire } from '../../../gpu/core/frameRetire.ts'
import { fullscreenDescriptor, preparedPipeline } from '../../../lighting/deferred/fullscreen.ts'
import { askedWhileLoading } from '../../../lighting/deferred/compileLedger.ts'
import { BACKDROP_CODE, BACKDROP_ENTRY, BACKDROP_LAYOUT } from './backdropWgsl.ts'
import { backdropSampler } from './sampler.ts'
import { uniformSlots, type UniformSlots } from '../../../session/memory/pools.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'

const FRAGMENT = 2

/** The layout and the module of the pass, made once a device. */
const backdropProgram = oncePerDevice((device: GPUDevice) => ({
  layout: device.createBindGroupLayout({
    label: 'Trillion3D backdrop',
    entries: [
      computeUniformEntry(0, { hasDynamicOffset: true }, FRAGMENT),
      computeTextureEntry(1, 'float', '2d', FRAGMENT),
      computeSamplerEntry(2, 'filtering', FRAGMENT),
    ],
  }),
  module: device.createShaderModule({ label: 'Trillion3D backdrop', code: BACKDROP_CODE }),
}))

/** The pipeline of the pass, made once a device and a target list, compiled off the frame once
 *  asked or started: at the far plane, tested against the scene's depth, writing none; into the lit
 *  image alone (a pass of its own), or first of the sky pass whose texture-feedback target is bound
 *  (`feedback`), which it writes none of. */
const backdropPipeline = oncePerDeviceKey((device: GPUDevice, feedback: boolean) => {
  const { layout, module } = backdropProgram(device)
  const colour: GPUColorTargetState[] = [{ format: HDR_FORMAT }]
  if (feedback) colour.push({ format: FEEDBACK_FORMAT, writeMask: 0 })
  return preparedPipeline(device, {
    ...fullscreenDescriptor(device, module, layout, BACKDROP_ENTRY, colour, 'Trillion3D backdrop'),
    depthStencil: {
      format: DEPTH_FORMAT,
      depthWriteEnabled: false,
      depthCompare: DEPTH_COMPARE_OR_EQUAL,
    },
  })
})

/** The pass's program on `device`, alone or within a sky pass with no feedback target, compiled off
 *  the frame as soon as a backdrop appears, while its picture goes up: asked before the session's
 *  first image — known ahead, made ahead: the first image waits for it —, started after it, no frame
 *  held (`askedWhileLoading`): the image keeps the background it had until it lands
 *  (`followSkyBackdrop`). Its state, compiled (`ready`) or compiling (`pending`). The one within a
 *  sky pass whose feedback target is bound is started where one is first drawn (`backdropInPass`). */
export function backdropPass(device: GPUDevice) {
  const pipeline = backdropPipeline(device, false)
  askedWhileLoading(device, pipeline)
  return pipeline
}

/** Whether the backdrop's program within a sky pass of `feedback` is compiled, started where it is
 *  not, no frame waiting for it: until it lands, the backdrop is drawn in a pass of its own ahead of
 *  the sky pass (`encodeSkyPass.ts`), the image never held for it. */
export const backdropInPass = (device: GPUDevice, feedback: boolean) =>
  backdropPipeline(device, feedback).start().ready

/** What one image of the pass is drawn with: the view's inverse matrix and eye, the picture and
 *  how it is shown, the size of the image. Its holder fills one again for each draw. */
export interface BackdropDraw {
  inverseViewProj: ArrayLike<number>
  /** The eye, scene metres, and the projection's clip-w weight: 1 perspective, 0 orthographic. */
  eye: ArrayLike<number>
  perspective: number
  /** The picture's view, read in linear light, its whole chain. */
  picture: GPUTextureView
  /** The sine and the cosine of its turn about the up axis. */
  turn: readonly [number, number]
  /** Intensity × the image's pre-exposure. */
  scale: number
  /** The size of the image drawn. */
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

/** The block of `draw`, written into the words. */
function writeBackdropBlock(words: Float32Array, draw: BackdropDraw) {
  const { at } = BACKDROP_LAYOUT,
    { eye, turn, size } = draw
  words.set(draw.inverseViewProj, at.inverseViewProj)
  putVec4(words, at.eye, eye[0]!, eye[1]!, eye[2]!, draw.perspective)
  putVec4(words, at.turn, turn[0], turn[1], draw.scale)
  putVec4(words, at.size, size[0], size[1])
}

/**
 * The backdrop of `draw` drawn into `pass`: one triangle over the image's pixels, where no surface
 * is — first of the sky pass (`feedback`: its texture-feedback target bound), or in a pass of its own
 * (`encodeBackdropPass`) —, its block written in a slot of its own. Whether it was drawn: not while
 * its program compiles.
 */
export function drawBackdrop(
  device: GPUDevice,
  holds: BackdropHolds,
  pass: GPURenderPassEncoder,
  draw: BackdropDraw,
  feedback: boolean,
) {
  const pipeline = backdropPipeline(device, feedback).get()
  if (!pipeline) return false
  drawWith(device, holds, pass, draw, pipeline)
  return true
}

/** The backdrop of `draw` drawn into `pass` by `pipeline`, its block written in a slot of its own. */
function drawWith(
  device: GPUDevice,
  holds: BackdropHolds,
  pass: GPURenderPassEncoder,
  draw: BackdropDraw,
  pipeline: GPURenderPipeline,
) {
  const offset = nextSlot(device, holds, draw.frame),
    buffer = holds.buffer!
  writeBackdropBlock(holds.words, draw)
  device.queue.writeBuffer(buffer, offset[0]!, holds.words)
  if (holds.group?.for !== draw.picture || holds.group.buffer !== buffer)
    holds.group = {
      for: draw.picture,
      buffer,
      group: device.createBindGroup({
        layout: backdropProgram(device).layout,
        entries: [
          { binding: 0, resource: { buffer, size: BACKDROP_LAYOUT.words * 4 } },
          { binding: 1, resource: draw.picture },
          { binding: 2, resource: backdropSampler(device) },
        ],
      }),
    }
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, holds.group.group, offset)
  pass.draw(3)
}

/** The backdrop's own pass, its views refilled in place for each image: the session's until its
 *  close puts them back (`frameRecord`). */
const descriptor = frameRecord<
  GPURenderPassDescriptor & {
    colorAttachments: GPURenderPassColorAttachment[]
    depthStencilAttachment: GPURenderPassDepthStencilAttachment
  }
>({
  label: 'Trillion3D backdrop',
  colorAttachments: [
    { view: undefined as unknown as GPUTextureView, loadOp: 'load', storeOp: 'store' },
  ],
  depthStencilAttachment: { view: undefined as unknown as GPUTextureView, depthReadOnly: true },
})

/**
 * The backdrop of `draw` in a pass of its own over the lit image `hdr` and the scene's depth
 * `depth`: an image with no sky pass (`drawBackdrop`). Whether it was drawn: not while its program
 * compiles, no pass begun then.
 */
export function encodeBackdropPass(
  device: GPUDevice,
  holds: BackdropHolds,
  encoder: GPUCommandEncoder,
  draw: BackdropDraw,
  hdr: GPUTextureView,
  depth: GPUTextureView,
) {
  const pipeline = backdropPipeline(device, false).get()
  if (!pipeline) return false
  descriptor.colorAttachments[0]!.view = hdr
  descriptor.depthStencilAttachment.view = depth
  const pass = encoder.beginRenderPass(descriptor)
  pass.setViewport(0, 0, draw.size[0], draw.size[1], 0, 1)
  drawWith(device, holds, pass, draw, pipeline)
  pass.end()
  return true
}

/** Gives back what the pass holds. */
export function releaseBackdropPass(device: GPUDevice, holds: BackdropHolds) {
  if (holds.buffer) retire(device, holds.buffer)
  holds.buffer = holds.slots = holds.group = undefined
}
