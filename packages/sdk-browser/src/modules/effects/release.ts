import type { EffectKind } from '../../../../sdk-core/src/world/effect/chain.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { viewGpu } from '../../frame/backend/state/view.ts'
import { EFFECT_KINDS } from './kindRules.ts'

/** Gives back what one view's chain holds of the kinds `off` (`WebgpuEffects.release`), and the
 *  chain itself where every kind is off (`whole`): made again by the first image that draws a pass.
 *  Whether it held any. */
function releaseIn(
  gpu: Pick<WebgpuPagesRuntime['gpu'], 'effects'>,
  off: readonly EffectKind[],
  whole: boolean,
) {
  const effects = gpu.effects
  if (!effects) return false
  if (!whole) return effects.release(off)
  effects.dispose()
  gpu.effects = undefined
  return true
}

/**
 * The effects module stopped, or a part of it: what the session holds of the kinds `off` in each of
 * its views — the main one and those drawn beside it, each with its own chain on the GPU — given
 * back at once, the chain itself where the module lets no kind draw (`EngineContext.effectsGate`),
 * each made again by the first image that draws a pass of one. Whether a view held any: an image
 * drawn since showed none where none did.
 */
export function releaseEffects(
  rt: Pick<WebgpuPagesRuntime, 'gpu' | 'views' | 'context'>,
  off: readonly EffectKind[],
) {
  const kinds = rt.context.effectsGate?.kinds
  const whole = !!kinds && EFFECT_KINDS.every((kind) => !kinds[kind])
  let held = releaseIn(viewGpu(rt, rt.views.main), off, whole)
  for (const view of rt.views.persistent) held = releaseIn(viewGpu(rt, view), off, whole) || held
  return held
}
