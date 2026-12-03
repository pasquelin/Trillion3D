import type { EffectKind, EffectPass } from '../../../../sdk-core/src/world/effect/chain.ts'
import { EFFECT_KINDS } from './kindRules.ts'

/** Counts the passes of each kind into `counts`, which it returns: nothing is allocated. */
export function countKinds(passes: readonly EffectPass[], counts: Record<EffectKind, number>) {
  for (const kind of EFFECT_KINDS) counts[kind] = 0
  for (const pass of passes) counts[pass.kind]++
  return counts
}
