import type { MotionBlur } from '../../../../../sdk-core/src/world/effect/motionBlur.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { flatFormOf, type BlurVariant } from './motionBlurLayout.ts'

/** The variants a blur of one or two directions flattens into, by the projection's form: made
 *  once, so a frame's ask allocates none. */
const VARIANTS = ([1, 2] as const).map((directions) =>
  [true, false].map((perspective): BlurVariant => ({ directions, flat: flatFormOf(perspective) })),
)

/**
 * Starts, off the frame, the temporal pass's nearest velocity that flattens the motion of a blur
 * that draws (`KIND_RULES.motionBlur.ask`): at prepare and at each frame's entry, never at the first
 * move — the view's own projection's once a frame named its camera, both forms before (a view drawn
 * through an orthographic camera flattens into floats, `flatFormOf`). Nothing waits for it: the
 * blur flattens its own motion until it lands (`fusedDispatch`, `../../taa/analysis.ts`).
 */
export function askFusedVelocity(_blur: MotionBlur, _device: GPUDevice, rt: WebgpuPagesRuntime) {
  const { temporal, kindSettings } = rt.gpu
  if (!temporal) return
  const directions = kindSettings.peek('motionBlur', rt.context).motionBlurDirections
  const [perspective, orthographic] = VARIANTS[directions > 1 ? 1 : 0]
  const named = rt.run.lastCamera !== undefined,
    drawsPerspective = rt.run.gate.cam.perspective !== 0
  if (!named || drawsPerspective) temporal.startFused(perspective)
  if (!named || !drawsPerspective) temporal.startFused(orthographic)
}
