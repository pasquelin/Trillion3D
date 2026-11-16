import type { FamilyName } from './host/families.ts'
import { waitsForRich } from '../modules/animation/engine.ts'
import { chainMayDraw } from '../modules/effects/world/engine.ts'
import type { MeasuredWorldOptions } from './options.ts'

/** What a session's frame draws with, among its options: they are read live, a world adding a
 *  pool, a pass or a guide to the objects it handed in. */
export type Held = Pick<
  MeasuredWorldOptions,
  'particles' | 'effects' | 'effectsGate' | 'guides' | 'animation'
>

/** Whether the frame draws a pass of the effect chain: one the effects module lets draw and the
 *  view's settings leave drawing (`chainMayDraw`), read live — a chain whose passes are all off,
 *  idle or of a kind switched off asks nothing, its code never fetched —; any pass where no world
 *  handed its word (`effectsGate`). */
const effectsDraw = ({ effects, effectsGate }: Held) =>
  !!effects?.size && (!effectsGate || chainMayDraw(effects.passes, effectsGate))

const used: FamilyName[] = []

/**
 * The optional families (`host/families.ts`) the next frame of a session draws with: the
 * particles of its pools, the passes of its effect chain once one can draw (`effects`), its guides
 * once one is shown while the guides module runs (`visibleInstances`, none while it is off), the
 * mixers' update of layers, masks, fades, listeners and root motion once a mixer asked it (with
 * the animation graph's family: its pose is never drawn without it) — while the world's animation
 * module runs, its frames waiting for none of it while it is off. Those the scene's surfaces
 * use — transmission, deformation — are its engine's, awaited where it prepares them; the engine
 * paints its diagnostic views itself. The controls of what the player drives (the avatar family)
 * draw nothing: no frame waits for them — the world draws on with the controls it has, and makes
 * theirs at the first frame once they came (`world/controls/controlsLoop.ts`); of the waits, the
 * opening's alone holds for them, loading them with its scene (`familyUse.ts`, `sessionFamilies`).
 * Read every frame: nothing is allocated.
 */
export function frameFamilies(held: Held): readonly FamilyName[] {
  // Written in place, cut to its count: emptied by `length = 0`, it gave its store back and the
  // next write made one, at each frame.
  let n = 0
  if (held.particles?.length) used[n++] = 'particles'
  if (effectsDraw(held)) used[n++] = 'effects'
  if (held.guides?.visibleInstances()) used[n++] = 'guides'
  if (waitsForRich(held.animation)) used[n++] = 'animationGraph'
  if (used.length !== n) used.length = n
  return used
}
