import {
  contextReader,
  nonNegativeSetting,
  numberSetting,
  rulesOf,
  type SettingOptions,
} from './settingRules.ts'

/**
 * THE FOLIAGE'S SETTINGS, the reference's `sg.FoliageQuality` group: the share of the copies of a
 * model's instances that scale with the density which are drawn (`foliageDensityScale`, the
 * reference's `foliage.DensityScale`, held within 0 to 1 as it clamps it), a copy drawn where its
 * random number is not above it (`ModelInstances.enableDensityScaling`); and the density a
 * terrain's grass is grown at, times its own (`grassDensityScale`, `grass.DensityScale`). Run-time
 * settings, as `./settingRules.ts` says; the view distance's group scales the copies' cull
 * distances, as the reference's `r.ViewDistanceScale` does.
 */
export const FOLIAGE_RULES = /* @__PURE__ */ (() =>
  rulesOf([
    numberSetting('foliageDensityScale', 1, [0, 1]),
    nonNegativeSetting('grassDensityScale', 1),
  ] as const))()
/** The foliage setting `field` of a runtime's context (`contextReader`): its default where the
 *  context holds none. */
export const readFoliageSetting = /* @__PURE__ */ contextReader(FOLIAGE_RULES)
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
