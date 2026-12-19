import { flagSetting, rulesOf, type SettingOptions } from './settingRules.ts'

/**
 * HOW A WORLD SHOWS WHAT IS STILL LOADING (`world.loading`): whether its first image waits for the
 * view ahead to load, whether what arrives comes in through a dither, and whether the far world not
 * loaded yet stands in a light mist. Run-time settings, as `./settingRules.ts` says, read by the
 * next frame; the quality levels write none of them. Each acts while the world loads alone: loaded,
 * the image is the page's own, to the bit, and the frame pays nothing for them.
 */
export const LOADING_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether the first image waits for the view ahead to load: every cell and mesh ahead within
     *  the veil's reach in, or under a stand-in close enough to pass for it. Off, every image is
     *  shown as soon as it is drawn, the world filling in on screen. Takes `true` or `false`.
     *  @defaultValue true */
    loadingVeil: flagSetting('loadingVeil', true),
    /** Whether what arrives while the world loads — an object shown for the first time, or the
     *  detail that replaces a stand-in — comes in through a dither of finer and finer dots over a
     *  fifth of a second, instead of at once. Takes `true` or `false`. @defaultValue true */
    loadingDither: flagSetting('loadingDither', true),
    /** Whether the far world not loaded yet stands in a light mist, which draws back as it
     *  arrives, laid over the page's own fog. Takes `true` or `false`. @defaultValue true */
    loadingMist: flagSetting('loadingMist', true),
  }))()
/** The field of one setting of the loading. */
export type LoadingField = keyof typeof LOADING_RULES
/** The loading's settings as a host writes them, by their fields: each its value, or nothing for
 *  its default. */
export type LoadingOptions = SettingOptions<typeof LOADING_RULES>
