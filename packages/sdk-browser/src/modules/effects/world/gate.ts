import type { EffectKind, EffectPass } from '../../../../../sdk-core/src/world/effect/chain.ts'
import { KIND_SWITCHES, passDraws } from './kindSwitches.ts'

/**
 * THE EFFECTS MODULE'S WORD ON A WORLD'S CHAIN, one for the world's life, held with its chain and
 * handed by reference to every session it opens (`EngineContext.effectsGate`), so each reads it
 * live:
 * - `kinds`: each kind of pass its part lets draw while the module runs, every kind off while it is
 *   off — written in place by the module's hooks (`createEffectsLife`), every kind on before them;
 *   a pass of a kind off is a declaration the frame passes by, as an idle one (`KindSettings.drawn`);
 * - `values`: the view's settings of each kind as the world holds them now, read through `setting`
 *   at each read, which the families a frame waits for decide by (`chainMayDraw`).
 */
export interface EffectsGate {
  readonly kinds: Record<EffectKind, boolean>
  readonly values: (kind: EffectKind) => unknown
}

/** The view's settings of each kind with rules (`KIND_SWITCHES[kind].settings`), each field a getter
 *  that reads `setting` by its name: made once, read live, allocating nothing. */
function liveValues(setting: (field: string) => unknown) {
  const values: Partial<Record<EffectKind, object>> = {}
  for (const kind of Object.keys(KIND_SWITCHES) as EffectKind[]) {
    const rules = KIND_SWITCHES[kind].settings
    if (!rules) continue
    const live = {}
    for (const field of Object.keys(rules))
      Object.defineProperty(live, field, { get: () => setting(field), enumerable: true })
    values[kind] = live
  }
  return values
}

/** A world's gate (`EffectsGate`), every kind on, its settings read through `setting` — the world's
 *  settings by name, as their rules resolved them. */
export function createEffectsGate(setting: (field: string) => unknown): EffectsGate {
  const values = liveValues(setting)
  return {
    kinds: { bloom: true, depthOfField: true, motionBlur: true, outline: true },
    values: (kind) => values[kind],
  }
}

/** Whether a pass of `passes` can draw as `gate` says now: its kind on, and drawing as the view's
 *  settings leave it (`passDraws`) — what a frame waits for the effects' code for
 *  (`session/frameFamilies.ts`), none asked for a chain that cannot draw. Allocates nothing. */
export function chainMayDraw(passes: readonly EffectPass[], gate: EffectsGate) {
  for (const pass of passes) if (gate.kinds[pass.kind] && passDraws(pass, gate.values)) return true
  return false
}
