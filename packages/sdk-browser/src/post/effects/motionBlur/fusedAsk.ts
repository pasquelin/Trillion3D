import type { EffectPass } from '../../../../../sdk-core/src/world/effect/chain.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { effectsShown } from '../stagePlan.ts'
import { flatFormOf, type BlurVariant } from './motionBlurLayout.ts'

/** The variants a blur of one or two directions flattens into, by the projection's form
 *  (perspective first): made once, so a frame's ask allocates none. */
const VARIANTS = ([1, 2] as const).map((directions) =>
  [true, false].map((perspective): BlurVariant => ({ directions, flat: flatFormOf(perspective) })),
)

/** The passes of the resolved image that draw, rewritten by each ask. */
const drawing: EffectPass[] = []

/** Whether `passes` hold a motion blur, read without a closure: a frame's ask allocates none. */
function drawsBlur(passes: readonly EffectPass[]) {
  for (const pass of passes) if (pass.kind === 'motionBlur') return true
  return false
}

/**
 * Asks, off the frame, the temporal pass's nearest velocity that flattens the motion of the chain's
 * blur, where the image shows a blur that draws on the resolved image: at prepare and at each frame's
 * entry, never first at a move — in the form of the view's projection, the camera the first view is
 * framed through before a frame names one (`EngineContext.orthographicView`; a view drawn through
 * an orthographic camera flattens into floats, `flatFormOf`). The frames are held until it lands:
 * the blur's own flattening picks other texels, and stands in for nothing (`fusedDispatch`,
 * `../../taa/analysis.ts`).
 */
export function askFusedVelocity(rt: WebgpuPagesRuntime) {
  const { temporal, kindSettings } = rt.gpu,
    chain = rt.context.effects
  if (!temporal || !chain?.size || !effectsShown(rt)) return
  if (!drawsBlur(kindSettings.drawn(chain.stage('after-resolve'), rt.context, drawing))) return
  const directions = kindSettings.peek('motionBlur', rt.context).motionBlurDirections
  const perspective =
    rt.run.lastCamera !== undefined
      ? rt.run.gate.cam.perspective !== 0
      : !rt.context.orthographicView
  temporal.askFused(VARIANTS[directions > 1 ? 1 : 0][perspective ? 0 : 1])
}
