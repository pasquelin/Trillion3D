import type { EffectChain, EffectKind } from '../../../../../sdk-core/src/world/effect/chain.ts'
import { EFFECT_PARTS } from '../../../../../sdk-core/src/modules/effects/descriptor.ts'
import type { EffectsLife } from '../../../session/world/worldModules.ts'
import type { EffectsGate } from './gate.ts'

/**
 * The life of a world's effects (`EffectsLife`), which the effects module's hooks switch: each kind
 * of `gate` written as the module's parts leave it — every kind off where the module is off —; the
 * kinds turned off handed to `release`, which gives back what the open session holds of them, and,
 * where a kind turned, `chain` touched, so the next image is drawn as it now says, a view at rest
 * included. The passes stay in the chain, declared in their place: a kind on again draws them, in the
 * chain's order, made again by its next image as at its first.
 */
export function createEffectsLife(
  gate: EffectsGate,
  chain: EffectChain,
  release: (kinds: readonly EffectKind[]) => void,
): EffectsLife {
  // The kinds the last switch turned off, kept from switch to switch.
  const off: EffectKind[] = []
  return {
    switch(parts) {
      off.length = 0
      let turned = false
      for (const kind of EFFECT_PARTS) {
        const on = !!parts && parts[kind] !== false
        if (gate.kinds[kind] === on) continue
        gate.kinds[kind] = on
        turned = true
        if (!on) off.push(kind)
      }
      if (off.length) release(off)
      if (turned) chain._touch()
    },
  }
}
