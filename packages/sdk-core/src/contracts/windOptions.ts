import {
  nonNegativeSetting,
  numberSetting,
  positiveSetting,
  rulesOf,
  type SettingOptions,
} from './settingRules.ts'

/**
 * THE WORLD'S WIND (`world.wind`): the way it blows over the ground, its speed, its gusts — how
 * strong, how often — and the size of its swirls, read by what the wind moves through its
 * state (`packages/sdk-browser/src/scene/wind/`). Run-time settings, as `./settingRules.ts` says,
 * read by the next frame; the quality levels write none of them. The gusts and the swirls advance
 * by the world's clock (`world.clock`), never by the frames: a paused world's wind stands, a
 * slowed one blows slower.
 */
export const WIND_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Degrees on the ground the wind blows toward, from the world's +X axis turning toward +Z:
     *  0 along +X, 90 along +Z. Takes a number from 0 to 360. @defaultValue 0 */
    windDirection: numberSetting('windDirection', 0, [0, 360]),
    /** Metres per second the wind blows at between its gusts, and the speed its swirls drift
     *  at along its direction; 0 is still air. Takes a finite number of at least 0.
     *  @defaultValue 3 */
    windSpeed: nonNegativeSetting('windSpeed', 3),
    /** How much a gust adds to the wind's speed at its height: 1 doubles it, 0 no gust. Takes a
     *  number from 0 to 1. @defaultValue 0.5 */
    windGustStrength: numberSetting('windGustStrength', 0.5, [0, 1]),
    /** Gusts a second on average, in hertz, each rising and falling smoothly; 0 none. Takes a
     *  number from 0 to 10. @defaultValue 0.2 */
    windGustFrequency: numberSetting('windGustFrequency', 0.2, [0, 10]),
    /** Metres across the wind's swirls: the size of the patches of stronger and weaker air that
     *  drift over the ground. Takes a finite number above 0. @defaultValue 30 */
    windScale: positiveSetting('windScale', 30),
  }))()
/** The field of one setting of the wind. */
export type WindField = keyof typeof WIND_RULES
/** The wind's settings as a host writes them, by their fields: each its value, or nothing for its
 *  default. */
export type WindOptions = SettingOptions<typeof WIND_RULES>
