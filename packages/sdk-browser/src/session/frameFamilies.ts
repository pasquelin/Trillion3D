import type { FamilyName } from './host/families.ts'
import { richUpdate } from '../../../sdk-core/src/world/animation/mixer.ts'
import type { MeasuredWorldOptions } from './options.ts'

/** What a session's frame draws with, among its options: they are read live, a world adding a
 *  pool, a pass or a guide to the objects it handed in. */
export type Held = Pick<MeasuredWorldOptions, 'particles' | 'effects' | 'guides' | 'pawns'>

const used: FamilyName[] = []

/**
 * The optional families (`host/families.ts`) the next frame of a session draws with: the
 * particles of its pools, the passes of its effect chain, its guides once it holds one (shown or
 * not, of any camera: the pass is compiled before one is drawn, `askGuidePass`), the
 * mixers' update of layers, masks, fades, listeners and root motion once a mixer asked it (with
 * the animation graph's family: its pose is never drawn without it), the controls of what the
 * player drives while the world's controls wait for them (the pawn family). Those the
 * scene's surfaces use — transmission, deformation — are its engine's, awaited where it prepares
 * them; the engine paints its diagnostic views itself. Read every frame: nothing is allocated.
 */
export function frameFamilies(held: Held): readonly FamilyName[] {
  used.length = 0
  if (held.particles?.length) used.push('particles')
  if (held.effects?.size) used.push('effects')
  if (held.guides?.vertexCount) used.push('guides')
  if (richUpdate.asked) used.push('animationGraph')
  if (held.pawns?.waiting) used.push('pawn')
  return used
}
