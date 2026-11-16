import { nonNegativeSetting, numberSetting, rulesOf, type SettingOptions } from './settingRules.ts'

/**
 * THE FOLIAGE'S SETTINGS, the reference's `sg.FoliageQuality` group: the share of the copies of a
 * model's instances that scale with the density which are drawn (`foliageDensityScale`, the
 * reference's `foliage.DensityScale`, held within 0 to 1 as it clamps it), a copy drawn where its
 * random number is not above it (`ModelInstances.enableDensityScaling`); and the density a
 * terrain's grass is grown at, times its own (`grassDensityScale`, `grass.DensityScale`). Run-time
 * settings, as `./settingRules.ts` says; the view distance's group scales the copies' cull
 * distances, as the reference's `r.ViewDistanceScale` does. The foliage module (`world.modules`,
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
  }))()
/** The field of one setting of the foliage. */
export type FoliageField = keyof typeof FOLIAGE_RULES
/** The foliage's settings as a host writes them, by their fields: each its value, or nothing for
 *  its default. */
export type FoliageOptions = SettingOptions<typeof FOLIAGE_RULES>

/** What each foliage level below the top writes, the reference's `[FoliageQuality@0]` to `@2`: no
 *  copy and no grass at `smooth`, 0.4 of them at `balanced`, 0.8 at `fine`; `max` and `cinematic`
 *  write nothing, every copy and the whole grass (`../runtime/qualityLevels.ts`). */
export const FOLIAGE_PRESET_LEVELS = {
  smooth: { foliageDensityScale: 0, grassDensityScale: 0 },
  balanced: { foliageDensityScale: 0.4, grassDensityScale: 0.4 },
  fine: { foliageDensityScale: 0.8, grassDensityScale: 0.8 },
  max: {},
  cinematic: {},
} as const
