import { DISPLAY_FORMAT } from '../../scene/targetFormats.ts'
import {
  fullscreenDescriptor,
  preparedPipeline,
  type PreparedPipeline,
  UNCULLED_TRIANGLES,
} from '../../lighting/deferred/fullscreen.ts'
import { loadedColourTarget } from '../../gpu/core/passTargets.ts'
import { frameRecord } from '../../frame/frameRecord.ts'
import { followLanding, type LandingGate } from '../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../why/names.ts'

/**
 * THE ONE SCREEN PASS OF THE DIAGNOSTIC VIEWS: a fragment stage `entry` of `code` (which lists `FULLSCREEN_VERTEX`) over the display image, painting only the
 * pixels it does not discard, on the bind group layouts `bind`, group by group, or the layout its program declares (`'auto'`)
 * (`fullscreenDescriptor`). Compiled off the frame, no image waiting for it: the view shows from the image its program landed
 * (`screenPassReady`), which its landing draws, the image drawn on without it meanwhile.
 */
export const screenPassPipeline = (
  device: GPUDevice,
  label: string,
  code: string,
  entry: string,
  bind: readonly GPUBindGroupLayout[] | 'auto' = 'auto',
) =>
  // Culling written out (`UNCULLED_TRIANGLES`, the default) as before: the slot census golden that records the
  // primitive is held by another branch (#1527 drops it once that branch lands).
  preparedPipeline(device, {
    ...fullscreenDescriptor(
      device,
      device.createShaderModule({ label, code }),
      bind,
      entry,
      [{ format: DISPLAY_FORMAT }],
      label,
    ),
    primitive: UNCULLED_TRIANGLES,
  }).start()

/**
 * The compiled program of a diagnostic view's pass, none while it compiles: started when it was made (`screenPassPipeline`), never
 * asked, so no image waits for a diagnostic view — it is swapped in, its compile followed to its landing on `device`'s ledger and
 * `gate` told then (`followLanding`, `CAUSE.programLanded`), so a view at rest is drawn again once, with it. A refused one is tried
 * again by its own timer, its landing heard as any retry's (`onRetryLanded`).
 */
export function screenPassReady<P>(
  device: GPUDevice,
  pipeline: PreparedPipeline<P>,
  gate: LandingGate,
) {
  if (pipeline.ready) return pipeline.get()
  followLanding(device, pipeline, gate, CAUSE.programLanded)
  return undefined
}

/** The display image a screen pass draws over, and its descriptor: written in place by each pass,
 *  the image let go once the pass is encoded — the record outlives the session. */
const { target: screenTarget, descriptor: SCREEN_PASS } = frameRecord(loadedColourTarget(''))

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
