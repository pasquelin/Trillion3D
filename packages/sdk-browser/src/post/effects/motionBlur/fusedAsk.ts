import type { EffectPass } from '../../../../../sdk-core/src/world/effect/chain.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { effectsShown } from '../stagePlan.ts'
import { flatFormOf, type BlurVariant } from './motionBlurLayout.ts'

/** The variants a blur of one or two directions flattens into, by the projection's form: made
 *  once, so a frame's ask allocates none. */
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
 * Starts, off the frame, the temporal pass's nearest velocity that flattens the motion of the chain's
 * blur, where the image shows a blur that draws on the resolved image: at prepare and at each frame's
 * entry, never at the first move — the view's own projection's once a frame named its camera, both
 * forms before (a view drawn through an orthographic camera flattens into floats, `flatFormOf`).
 * Nothing waits for it: the blur flattens its own motion until it lands (`fusedDispatch`,
 * `../../taa/analysis.ts`).
 */
export function startFusedVelocity(rt: WebgpuPagesRuntime) {
  const { temporal, kindSettings } = rt.gpu,
    chain = rt.context.effects
  if (!temporal || !chain?.size || !effectsShown(rt)) return
  if (!drawsBlur(kindSettings.drawn(chain.stage('after-resolve'), rt.context, drawing))) return
  const directions = kindSettings.peek('motionBlur', rt.context).motionBlurDirections
  const [perspective, orthographic] = VARIANTS[directions > 1 ? 1 : 0]
  const named = rt.run.lastCamera !== undefined,
    drawsPerspective = rt.run.gate.cam.perspective !== 0
  if (!named || drawsPerspective) temporal.startFused(perspective)
  if (!named || !drawsPerspective) temporal.startFused(orthographic)
}
