import { flagSetting, rulesOf, type SettingOptions } from './settingRules.ts'

/**
 * HOW A WORLD SHOWS WHAT IS STILL LOADING (`world.loadingDisplay`; `world.loading` is what a person
 * waits for, the indicator's snapshot): whether its first image waits for the view ahead to load.
 * Run-time settings, as `./settingRules.ts` says, read by the next frame; the quality levels write
 * none of them. Each acts while the world loads alone: loaded, the image is the page's own.
 */
export const LOADING_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether the first image waits for the view ahead to load: every cell and mesh ahead within
     *  the veil's reach in, or under a stand-in close enough to pass for it. Off, every image is
     *  shown as soon as it is drawn, the world filling in on screen. Takes `true` or `false`.
     *  @defaultValue true */
    loadingVeil: flagSetting('loadingVeil', true),
  }))()
/** The field of one setting of the loading. */
export type LoadingField = keyof typeof LOADING_RULES
/** The loading's settings as a host writes them, by their fields: each its value, or nothing for
 *  its default. */
export type LoadingOptions = SettingOptions<typeof LOADING_RULES>
