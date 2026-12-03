import { PRESENT_AT_SHADER } from './presentWgsl.ts'
import { heldColour } from './heldAttachment.ts'
import { preparedPipeline, started } from '../../lighting/deferred/fullscreen.ts'
import { DIRECT_PRESENT_PASS, VIEW_PRESENT_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { computeTextureEntry, sequentialEntries } from './computeBindings.ts'
import { frameRecord } from '../../frame/frameRecord.ts'

/** A rectangle of the canvas, in canvas pixels from the top left. */
export type PresentRect = { x: number; y: number; width: number; height: number }

/** The present program: its bind group layout, its pipeline compiled as it is made, and the one
 *  that fills a placed view's bars (`presentBars`), compiled at its first ask (`bars`). */
function presentProgram(device: GPUDevice, format: GPUTextureFormat) {
  const layout = device.createBindGroupLayout({
    entries: [computeTextureEntry(0, 'unfilterable-float', '2d', GPUShaderStage.FRAGMENT)],
  })
  const module = device.createShaderModule({ code: PRESENT_AT_SHADER })
  const descriptor = (entryPoint: string): GPURenderPipelineDescriptor => ({
    layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
    vertex: { module, entryPoint: 'fullscreenAt' },
    fragment: { module, entryPoint, targets: [{ format }] },
    primitive: { topology: 'triangle-list' },
  })
  const pipeline = started(preparedPipeline(device, descriptor('presentAt')))
  let bars: typeof pipeline | undefined
  return {
    layout,
    pipeline,
    bars: () => (bars ??= started(preparedPipeline(device, descriptor('presentBars')))),
  }
}

/** `area` clipped to a canvas of `canvas`'s size, written into `into`: the part past its right or
 *  bottom edge left out, none at all for an area that starts left of or above it. Whether any of
 *  it is shown. */
function clipped(area: PresentRect, canvas: { width: number; height: number }, into: PresentRect) {
  into.x = area.x
  into.y = area.y
  into.width = Math.min(area.width, canvas.width - area.x)
  into.height = Math.min(area.height, canvas.height - area.y)
  return into.width > 0 && into.height > 0 && area.x >= 0 && area.y >= 0
}

/** The bind group of an image, made once and kept as long as the image. */
function imageGroups(device: GPUDevice, layout: GPUBindGroupLayout) {
  // One group an image, kept as long as the image: every view presents its own each frame
  // (`gpu/bind/bindIdentity.ts`, its one exception).
  const groups = new WeakMap<GPUTexture, GPUBindGroup>()
  return (image: GPUTexture) => {
    let made = groups.get(image)
    if (!made) {
      made = device.createBindGroup({
        layout,
        entries: sequentialEntries([image.createView()]),
      })
      groups.set(image, made)
    }
    return made
  }
}

/**
 * THE ONE PRESENT PROGRAM: an image copied texel for pixel to the canvas at an origin — the whole
 * canvas at the origin 0, cleared first (`whole`), or a persistent view's rectangle, what the main
 * view and the other views presented there this frame kept (`at`). The origin rides in the draw's
 * first instance (`PRESENT_AT_SHADER`), so one pipeline serves both, compiled off the frame as the
 * presenter is made (`presentation.ts`).
 */
const wholeTarget = heldColour({ loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] })
const WHOLE: GPURenderPassDescriptor = frameRecord({
  label: DIRECT_PRESENT_PASS,
  colorAttachments: [wholeTarget],
})
const placedTarget = { loadOp: 'load', storeOp: 'store' } as GPURenderPassColorAttachment
const PLACED: GPURenderPassDescriptor = frameRecord({
  label: VIEW_PRESENT_PASS,
  colorAttachments: [placedTarget],
})
/** The main view at a rectangle of its canvas (`world.viewport`): the canvas cleared first, as
 *  the whole image clears it, then the image placed. */
const clearedTarget = heldColour({ loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] })
const CLEARED: GPURenderPassDescriptor = frameRecord({
  label: VIEW_PRESENT_PASS,
  colorAttachments: [clearedTarget],
})

const shown: PresentRect = { x: 0, y: 0, width: 0, height: 0 },
  barred: PresentRect = { x: 0, y: 0, width: 0, height: 0 }

export function createPresent(device: GPUDevice, format: GPUTextureFormat) {
  const { layout, pipeline, bars } = presentProgram(device, format)
  const group = imageGroups(device, layout)
  return {
    /** Compiles the program off the frame — already asked when it was made —, and the one of the
     *  bars, before a view placed on the canvas presents. */
    prepare: () => Promise.all([pipeline.prepare(), bars().prepare()]),
    /** Whether the program draws now (not while it compiles): a canvas's texture is taken only to
     *  be drawn into (`presentOn`). */
    ready: () => !!pipeline.get(),
    /** Draws `image` over the whole of `view`, cleared first. Whether it drew: not while the
     *  program compiles. */
    whole(encoder: GPUCommandEncoder, view: GPUTextureView, image: GPUTexture) {
      const program = pipeline.get()
      if (!program) return false
      wholeTarget.view = view
      const pass = encoder.beginRenderPass(WHOLE)
      pass.setPipeline(program)
      pass.setBindGroup(0, group(image))
      pass.draw(3)
      pass.end()
      return true
    },
    /** Draws `image` at `at` of `view`, the rest kept — or cleared first (`clear`): the main view
     *  at a rectangle of its canvas —, inside `frame` filled black first where one is given: a view
     *  placed on the canvas whose camera keeps its own shape (`WebgpuView.frame`). `canvas` is the
     *  canvas's size: the part of a rectangle past its right or bottom edge is not drawn, and one
     *  that starts left of or above it is not drawn at all. Whether it presented: not while a
     *  program it draws with compiles. */
    at(
      encoder: GPUCommandEncoder,
      view: GPUTextureView,
      image: GPUTexture,
      at: PresentRect,
      canvas: { width: number; height: number },
      clear = false,
      frame?: PresentRect,
    ) {
      const drawn = clipped(at, canvas, shown),
        framed = !!frame && clipped(frame, canvas, barred)
      if (!drawn && !framed && !clear) return true
      const program = pipeline.get(),
        black = framed ? bars().get() : undefined
      if (!program || (framed && !black)) return false
      const target = clear ? clearedTarget : placedTarget
      target.view = view
      const pass = encoder.beginRenderPass(clear ? CLEARED : PLACED)
      if (black) draw(pass, black, group(image), barred, 0)
      if (drawn) draw(pass, program, group(image), shown, at.x + at.y * 65536)
      pass.end()
      return true
    },
  }
}

/** One fullscreen triangle of `program` over `area` of the pass's target, reading `image`, the
 *  origin it reads riding in its first instance (`PRESENT_AT_SHADER`). */
function draw(
  pass: GPURenderPassEncoder,
  program: GPURenderPipeline,
  image: GPUBindGroup,
  area: PresentRect,
  origin: number,
) {
  pass.setPipeline(program)
  pass.setBindGroup(0, image)
  pass.setViewport(area.x, area.y, area.width, area.height, 0, 1)
  pass.setScissorRect(area.x, area.y, area.width, area.height)
  pass.draw(3, 1, 0, origin)
}
