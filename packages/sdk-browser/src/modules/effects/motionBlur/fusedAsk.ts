import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { motionWanted } from '../stagePlan.ts'
import { flatFormOf, type BlurVariant } from './motionBlurLayout.ts'

/** The variants a blur of one or two directions flattens into, by the projection's form
 *  (perspective first): made once, so a frame's ask allocates none. */
const VARIANTS = ([1, 2] as const).map((directions) =>
  [true, false].map((perspective): BlurVariant => ({ directions, flat: flatFormOf(perspective) })),
)

/**
 * Knows ahead, off the frame, the temporal pass's nearest velocity that flattens the motion of the
 * chain's blur, where the image shows a blur that draws on the resolved image (`motionWanted`: the
 * blur is the one kind that reads the motion): at prepare and at each frame's entry, never first at a
 * move — in the form of the view's projection, the camera the first view is framed through before a
 * frame names one (`EngineContext.orthographicView`; a view drawn through an orthographic camera
 * flattens into floats, `flatFormOf`). The session's first image waits for it; after it, a blur
 * turned on is started, no frame held, the blur flattening its own motion until it lands, as where
 * the device cannot bind it, and the image that hands it a flattening swaps it in (`fusedSwapped`,
 * `../../../post/taa/analysis.ts`).
 */
export function askFusedVelocity(rt: WebgpuPagesRuntime) {
  const { temporal, kindSettings } = rt.gpu
  if (!temporal || !motionWanted(rt)) return
  const directions = kindSettings.peek('motionBlur', rt.context).motionBlurDirectionCount
  // The frame's own reading of the projection (`describeImage`), which keys the variant it binds.
  const perspective =
    rt.run.lastCamera !== undefined
      ? rt.run.gate.cam.perspective > 0.5
      : !rt.context.orthographicView
  temporal.askFused(VARIANTS[directions > 1 ? 1 : 0][perspective ? 0 : 1])
}
