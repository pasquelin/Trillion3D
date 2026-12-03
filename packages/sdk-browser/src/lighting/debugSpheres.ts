// What the two debug sphere draws share (the lightmap's samples, the translucent light volume's cells): the pipeline's descriptor, a uniform block rewritten only where it changed (`uniformBlock`), and the pass.
import { DEPTH_COMPARE_OR_EQUAL } from '../camera/depthConvention.ts'
import { DEPTH_FORMAT } from '../scene/targetFormats.ts'
import { preparedPipeline } from './deferred/fullscreen.ts'

/** What differs from one sphere draw to the other: its program, its layout and the targets it writes. */
export interface SpheresProgram {
  readonly label: string
  readonly module: GPUShaderModule
  readonly vertex: string
  readonly fragment: string
  readonly layout: GPUPipelineLayout | 'auto'
  readonly targets: readonly GPUColorTargetState[]
}

/** The spheres' pipeline, asked off the frame: drawn without culling, depth tested and written like any surface (the depth runs 1 at the near plane to 0 at infinity). */
export function askSpheresPipeline(device: GPUDevice, program: SpheresProgram) {
  const { module } = program
  return preparedPipeline(device, {
    label: program.label,
    layout: program.layout,
    vertex: { module, entryPoint: program.vertex },
    fragment: { module, entryPoint: program.fragment, targets: program.targets },
    primitive: { topology: 'triangle-list', cullMode: 'none' },
    depthStencil: {
      format: DEPTH_FORMAT,
      depthWriteEnabled: true,
      depthCompare: DEPTH_COMPARE_OR_EQUAL,
    },
  }).ask()
}

/** The descriptor of a sphere draw's pass of `colours` targets, `label`: made once a draw, its views written over at each image
 *  (`beginSpheresPass`). */
export function createSpheresPass(label: string, colours: number) {
  const colorAttachments: GPURenderPassColorAttachment[] = []
  for (let at = 0; at < colours; at++)
    colorAttachments.push({ view: undefined!, loadOp: 'load', storeOp: 'store' })
  const depthStencilAttachment: GPURenderPassDepthStencilAttachment = {
    view: undefined!,
    depthLoadOp: 'load',
    depthStoreOp: 'store',
  }
  return { label, colorAttachments, depthStencilAttachment }
}

/** A sphere draw's pass descriptor (`createSpheresPass`). */
export type SpheresPass = ReturnType<typeof createSpheresPass>

/** The pass of a sphere draw over its kept descriptor `pass`: its colours `colours` kept as they are, the scene's depth tested and
 *  written. Nothing made: the views are written in place, and let go once the pass begun, so the descriptor holds no target. */
export function beginSpheresPass(
  encoder: GPUCommandEncoder,
  pass: SpheresPass,
  colours: readonly GPUTextureView[],
  depth: GPUTextureView,
) {
  const { colorAttachments, depthStencilAttachment } = pass
  for (let at = 0; at < colorAttachments.length; at++) colorAttachments[at]!.view = colours[at]!
  depthStencilAttachment.view = depth
  const begun = encoder.beginRenderPass(pass)
  for (let at = 0; at < colorAttachments.length; at++) colorAttachments[at]!.view = undefined!
  depthStencilAttachment.view = undefined!
  return begun
}
