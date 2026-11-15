import type { EffectKind, EffectPass } from '../../../../sdk-core/src/world/effect/chain.ts'
import type { Bloom } from '../../../../sdk-core/src/world/effect/bloom.ts'
import type { DepthOfField } from '../../../../sdk-core/src/world/effect/depthOfField.ts'
import type { MotionBlur } from '../../../../sdk-core/src/world/effect/motionBlur.ts'
import type { Outline } from '../../../../sdk-core/src/world/effect/outline.ts'
import { EFFECT_KINDS } from './kindRules.ts'

/** Every built-in pass; a kind without its class here has no pass to draw (`never`). */
type BuiltIn = DepthOfField | MotionBlur | Bloom | Outline
/** The pass of one kind: what a renderer's implementation of that kind draws. */
export type EffectPassOf<K extends EffectKind> = Extract<BuiltIn, { kind: K }>

/** Counts the passes of each kind into `counts`, which it returns: nothing is allocated. */
export function countKinds(passes: readonly EffectPass[], counts: Record<EffectKind, number>) {
  for (const kind of EFFECT_KINDS) counts[kind] = 0
  for (const pass of passes) counts[pass.kind]++
  return counts
}
