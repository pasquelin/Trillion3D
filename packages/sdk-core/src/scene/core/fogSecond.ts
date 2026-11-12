/**
 * THE FOG'S SECOND LAYER: another medium that thins out with height, added to the first.
 *
 * The two layers share one ray: what the light crosses is the sum of their line integrals
 * (`fogHeight.ts` states the law of one), so a thin haze at the ground and a thicker layer higher
 * up, say, are one fog. The second layer has its own density, falloff and base height — the first
 * layer's `baseHeight` plus its `heightShift` — and nothing else: its colour, opacity, distances
 * and lobe are the first layer's. It is off by default, a density of zero; a fog whose first layer
 * has none still shows where the second has one.
 */
import { clampSecondLayer, FOG_BOUNDS } from './fogBounds.ts'
import { rangedObjectOf, type FogRange } from './fogChecks.ts'
import { ANY_NUMBER, numberSetting, rulesOf } from '../../contracts/settingRules.ts'

/** The second layer of a height fog (`SceneHeightFog.secondLayer`). */
export interface SceneSecondLayer {
  /** Density of the second layer at its base, per metre, held to 0 to 1 at every run: a value past
   *  1 reads as 1; 0, the default, is no second layer. Takes a number from 0 to 1. @defaultValue
   *  0 */
  baseDensity?: number
  /** How fast the second layer thins out with height, per metre, held to 0 to 0.2 at every run: it
   *  halves every 1 / falloff metres. Takes a number from 0 to 0.2. @defaultValue 0.02 */
  falloff?: number
  /** Where the second layer's base lies above the first layer's baseHeight, in metres, negative
   *  below. @defaultValue 0 */
  heightShift?: number
}

/** The second layer with every field set. */
export interface ResolvedSecondLayer {
  baseDensity: number
  falloff: number
  heightShift: number
}

/** The defaults of the second layer: none of it, the first layer's falloff, at its height. */
export const SECOND_FOG_DEFAULTS: ResolvedSecondLayer = {
  baseDensity: 0,
  falloff: 0.02,
  heightShift: 0,
}

/** The second layer's settings by rule (`SceneSecondLayer`): its defaults (`SECOND_FOG_DEFAULTS`)
 *  and the range every run holds its density and falloff to (`FOG_BOUNDS`) — a number past it is
 *  not refused, it reads as the bound —, what the sky's schema publishes
 *  (`../../llm/skySchema.ts`). */
export const SECOND_LAYER_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Density of the second layer at its base, per metre, held to 0 to 1 at every run: a value
     *  past 1 reads as 1; 0, the default, is no second layer. Takes a number from 0 to 1.
     *  @defaultValue 0 */
    baseDensity: numberSetting(
      'baseDensity',
      SECOND_FOG_DEFAULTS.baseDensity,
      FOG_BOUNDS.baseDensity,
    ),
    /** How fast the second layer thins out with height, per metre, held to 0 to 0.2 at every run:
     *  it halves every 1 / falloff metres. Takes a number from 0 to 0.2. @defaultValue 0.02 */
    falloff: numberSetting('falloff', SECOND_FOG_DEFAULTS.falloff, FOG_BOUNDS.falloff),
    /** Where the second layer's base lies above the first layer's baseHeight, in metres, negative
     *  below. @defaultValue 0 */
    heightShift: numberSetting('heightShift', SECOND_FOG_DEFAULTS.heightShift, ANY_NUMBER),
  }))()

/** The second layer a declaration is, every field set and held to its bounds as every run holds
 *  it: the defaults for what it leaves out. */
export function resolveSecondLayer(second: SceneSecondLayer | undefined): ResolvedSecondLayer {
  const held = clampSecondLayer(second ?? {})
  return { ...SECOND_FOG_DEFAULTS, ...held }
}

/** The range of each number of the second layer. */
const SECOND_RANGES = {
  baseDensity: [0, Infinity],
  falloff: [0, Infinity],
  heightShift: [-Infinity, Infinity],
} as const satisfies Record<string, FogRange>

/** A second layer checked, a copy of what it declares: its densities and falloff ≥ 0, its offset
 *  finite. A number past the bounds is not refused: it reads as the bound (`clampSecondLayer`). */
export function validateSecondLayer(second: unknown, fog: unknown): SceneSecondLayer {
  return rangedObjectOf<SceneSecondLayer>(second, 'secondLayer', SECOND_RANGES, fog)
}
