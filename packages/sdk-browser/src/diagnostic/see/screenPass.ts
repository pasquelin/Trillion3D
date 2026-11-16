import { DISPLAY_FORMAT } from '../../scene/targetFormats.ts'
import { preparedPipeline, type PreparedPipeline } from '../../lighting/deferred/fullscreen.ts'
import { sequentialEntries } from '../../gpu/core/computeBindings.ts'
import { frameRecord } from '../../frame/frameRecord.ts'
import { followLanding, type LandingGate } from '../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../why/names.ts'

/** The vertex stage of a screen pass: one triangle that covers the viewport; the fragment stage chooses the pixels it paints. */
export const SCREEN_PASS_VERTEX = `@vertex fn screenPassVs(@builtin(vertex_index) vertex:u32)->@builtin(position) vec4f{
 let corner=vec2f(f32((vertex<<1u)&2u),f32(vertex&2u));
 return vec4f(corner*2.0-vec2f(1.0),0.0,1.0);
}`

/**
 * THE ONE SCREEN PASS OF THE DIAGNOSTIC VIEWS: a fragment stage `entry` of `code` (which includes `SCREEN_PASS_VERTEX`) over the display image, painting only the
 * pixels it does not discard. Compiled off the frame, no image waiting for it: the view shows from the image its program landed
 * (`screenPassReady`), which its landing draws, the image drawn on without it meanwhile.
 */
export function screenPassPipeline(
  device: GPUDevice,
  label: string,
  code: string,
  entry: string,
  layout: GPUPipelineLayout | 'auto' = 'auto',
) {
  const module = device.createShaderModule({ label, code })
  return preparedPipeline(device, {
    label,
    layout,
    vertex: { module, entryPoint: 'screenPassVs' },
    fragment: { module, entryPoint: entry, targets: [{ format: DISPLAY_FORMAT }] },
    primitive: { topology: 'triangle-list', cullMode: 'none' },
  }).start()
}

/**
 * The compiled program of a diagnostic view's pass, none while it compiles: started when it was made (`screenPassPipeline`), never
 * asked, so no image waits for a diagnostic view — it is swapped in, its compile followed to its landing on `device`'s ledger and
 * `gate` told then (`followLanding`, `CAUSE.programLanded`), so a view at rest is drawn again once, with it. A refused one is tried
 * again by its own timer, its landing heard as any retry's (`onRetryLanded`).
 */
export function screenPassReady(
  device: GPUDevice,
  pipeline: PreparedPipeline<GPURenderPipeline>,
  gate: LandingGate,
) {
  if (pipeline.ready) return pipeline.get()
  followLanding(device, pipeline, gate, CAUSE.programLanded)
  return undefined
}

/** The bind group of a pass whose layout the pipeline derives — a screen pass's, or any render or compute pass's —: `resources`
 *  at the bindings 0, 1, 2... of `pipeline`'s group `index`. */
export const screenPassGroup = (
  device: GPUDevice,
  pipeline: GPUComputePipeline | GPURenderPipeline,
  resources: readonly GPUBindingResource[],
  index = 0,
) =>
  device.createBindGroup({
    layout: pipeline.getBindGroupLayout(index),
    entries: sequentialEntries(resources),
  })

/** The display image a screen pass draws over, and its descriptor: written in place by each pass,
 *  the image let go once the pass is encoded — the record outlives the session. */
const screenTarget = { loadOp: 'load', storeOp: 'store' } as GPURenderPassColorAttachment
const SCREEN_PASS = frameRecord({ label: '', colorAttachments: [screenTarget] })

/** Draws `pipeline` over `target` with `groups` at the groups 0, 1... , inside `rect` (x, y, width, height in pixels) or the whole image. */
export function drawScreenPass(
  encoder: GPUCommandEncoder,
  label: string,
  pipeline: GPURenderPipeline,
  target: GPUTextureView,
  groups: readonly GPUBindGroup[],
  rect?: readonly [number, number, number, number],
) {
  SCREEN_PASS.label = label
  screenTarget.view = target
  const pass = encoder.beginRenderPass(SCREEN_PASS)
  if (rect) pass.setViewport(rect[0], rect[1], rect[2], rect[3], 0, 1)
  pass.setPipeline(pipeline)
  for (let at = 0; at < groups.length; at++) pass.setBindGroup(at, groups[at]!)
  pass.draw(3)
  pass.end()
  screenTarget.view = undefined as never
}
