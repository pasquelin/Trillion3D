import { defineModule } from '../descriptor.ts'
import type { EffectKind } from '../../world/effect/chain.ts'

/** The parts of the effects module: one for each kind of pass the chain draws, named as the kind
 *  (`EffectKind`), each switched alone. */
export const EFFECT_PARTS = [
  'bloom',
  'depthOfField',
  'motionBlur',
  'outline',
] as const satisfies readonly EffectKind[]

/**
 * The effects module: the passes of the world's effect chain (`world.effects`) — the bloom, the
 * depth of field, the motion blur and the outline —, drawn by code fetched the first time one can
 * draw, each kind a part switched alone. On unless a source switches it off, so a page that says
 * nothing draws its chain as it always did. Off, or a part off, it holds nothing of those kinds: no
 * pass, no target, no program, no history, no code fetched; the passes stay in the chain, declared
 * in their place, and are drawn again when it is switched back on. The post-process materials the
 * chain holds (`blendables`) are no part of it.
 */
export const EFFECTS_MODULE = defineModule({
  name: 'effects',
  summary:
    "The passes of a world's effect chain — the bloom, the depth of field, the motion blur and the outline —, each a part switched alone.",
  enabledByDefault: true,
  requires: [],
  parts: EFFECT_PARTS,
})
