/**
 * THE FRAME OF A WORLD'S RUNTIME (`../runtime.ts`): the one frame whoever leads it — the session's
 * own loop or the page (`world.render`) —, and the frame a page asks, drawn once nothing it waits
 * for is on its way.
 */
import { reportUncaught } from '../../../diagnostic/events/thrown.ts'
import type { FrameMetrics } from '../../../../../sdk-core/src/contracts/metrics.ts'
import { askedFrame } from './askedFrame.ts'
import { NOT_DRAWN } from './frames.ts'
import { firstOpening } from '../readiness.ts'
import type { WorldReopens, WorldRuntimeParts } from '../runtimeParts.ts'

/** THE WORLD'S FRAME, whoever leads it: `beforeFrame` steps (`ahead`), applies every change since
 *  the last frame and follows the canvas and camera; `afterDraw` hands the metrics on — the
 *  dynamic uploads told, a reopen said, the world's hooks run. The session's own loop calls both
 *  around its draw; `draw`, the frame `render` asks, calls them around its own. A session that does
 *  not draw (`MeasuredWorldOptions.drawing`) lives the frame after `beforeFrame`
 *  (`MeasuredWorld.live`): no image, so no `afterDraw`, and the frame answers the metrics of none
 *  (`NOT_DRAWN`). */
export function worldFrame(parts: WorldRuntimeParts, apply: () => void) {
  const { inputs, state, contents, track, led, placeCamera } = parts
  const beforeFrame = (ahead?: () => void) => {
    ahead?.()
    apply()
    if (!state.explorer) return
    if (led) state.explorer.followCanvas()
    inputs.placeMain?.()
    placeCamera(state.explorer.camera)
  }
  const afterDraw = (metrics: FrameMetrics) => {
    contents.cuts.dynamic.drew(metrics)
    track.drew()
    inputs.frame(metrics)
  }
  const draw = (ahead?: () => void) => {
    // A headless world's frame is lived by its parts: stepped, its hooks run, no image.
    if (!state.explorer) return inputs.headless?.lived(() => beforeFrame(ahead), afterDraw) ?? null
    beforeFrame(ahead) // what it applies may close the session: that frame has no image
    const session = state.explorer
    if (!session) return null
    if (!session.drawing) {
      session.live()
      return NOT_DRAWN
    }
    const metrics = session.render()
    afterDraw(metrics)
    return metrics
  }
  return { beforeFrame, afterDraw, draw }
}

/** The frame a page asks (`world.render`), drawn by `draw` once nothing it waits for is on its way:
 *  the session opening — the first one, asked by this frame if need be —, the families the frame
 *  draws with, or a wait for pages drawing its images (`familyUse.ts`); a headless world's frame
 *  waits for nothing, and is lived at once. */
export function askedRender(
  parts: WorldRuntimeParts,
  reopens: WorldReopens,
  draw: ReturnType<typeof worldFrame>['draw'],
) {
  const { inputs, state } = parts
  return askedFrame({
    waits: () =>
      state.explorer
        ? state.explorer.frameWaits()
        : inputs.headless
          ? null
          : (parts.resolves.running ?? reopens.running ?? firstOpening(parts, reopens)),
    draw,
    closed: () => state.disposed,
    // Drawn past the page's call: said, and reported as an uncaught error is (`interactive.ts`).
    failed(error) {
      reportUncaught(
        'A frame asked by world.render() failed',
        error,
        inputs.canvas.ownerDocument?.defaultView,
      )
    },
  })
}
