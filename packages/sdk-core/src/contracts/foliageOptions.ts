import {
  integerSetting,
  nonNegativeSetting,
  numberSetting,
  rulesOf,
  type SettingOptions,
} from './settingRules.ts'

/**
 * THE FOLIAGE'S SETTINGS: the share of the copies of a
 * model's instances that scale with the density which are drawn (`foliageDensityScale`, held
 * within 0 to 1), a copy drawn where its
 * random number is not above it (`ModelInstances.enableDensityScaling`); and the density a
 * terrain's grass is grown at, times its own (`grassDensityScale`); the distance its blades cast
 * shadows to, times their own (`grassShadowDistanceScale`), and how many levels of the sun's
 * clipmap their shadows keep still under the wind (`grassWindShadowLevelBias`). Run-time
 * settings, as `./settingRules.ts` says; the view distance's group scales the copies' cull
 * distances. The foliage module (`world.modules`,
 * `foliage`, on by default) is a switch over the copies' density, never in its place: off, no copy
 * that scales with it is drawn whatever `foliageDensityScale` says, which stays as written; the
 * grass grows by `grassDensityScale` whatever it says.
 */
export const FOLIAGE_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Share of the copies of a model's instances that scale with the density
     *  (enableDensityScaling) which are drawn: a copy is drawn where its random number
     *  (perInstanceRandom) is not above it, 1 every copy, 0 none (foliage.DensityScale). Takes a
     *  number from 0 to 1. @defaultValue 1 */
    foliageDensityScale: numberSetting('foliageDensityScale', 1, [0, 1]),
    /** Scale of the density a terrain's grass is grown at, times each grass type's own
     *  (grass.DensityScale): 0 grows none. Takes a finite number of at least 0. @defaultValue 1 */
    grassDensityScale: nonNegativeSetting('grassDensityScale', 1),
    /** Scale of the distance a terrain's grass blades cast shadows to, times each variety's own
     *  (blades.shadowDistance): 0 casts none. Their shadows reach the sun's clipmap level holding
     *  that distance, then the contact shadows take over. Takes a number from 0 to 4.
     *  @defaultValue 1 */
    grassShadowDistanceScale: numberSetting('grassShadowDistanceScale', 1, [0, 4]),
    /** Levels of the sun's clipmap, finer than the first whose texel spans the grass blades' sway
     *  under the wind, from which their shadows stop moving with it: drawn once in their pose
     *  under the wind's mean and kept, so the wind costs those levels nothing. 0 moves them
     *  wherever the sway spans a texel; more keeps more of them still. Their shadows never move
     *  past a third of their distance. Takes a whole number from 0 to 8. @defaultValue 3 */
    grassWindShadowLevelBias: integerSetting('grassWindShadowLevelBias', 3, [0, 8]),
  }))()
/** The field of one setting of the foliage. */
export type FoliageField = keyof typeof FOLIAGE_RULES
/** The foliage's settings as a host writes them, by their fields: each its value, or nothing for
 *  its default. */
export type FoliageOptions = SettingOptions<typeof FOLIAGE_RULES>

/** What each foliage level below the top writes: no
 *  copy and no grass at `smooth`, 0.4 of them at `balanced`, 0.8 at `fine`; `max` and `cinematic`
 *  write nothing, every copy and the whole grass (`../runtime/qualityLevels.ts`). */
export const FOLIAGE_PRESET_LEVELS = {
  smooth: { foliageDensityScale: 0, grassDensityScale: 0 },
  balanced: { foliageDensityScale: 0.4, grassDensityScale: 0.4 },
  fine: { foliageDensityScale: 0.8, grassDensityScale: 0.8 },
  max: {},
  cinematic: {},
} as const
