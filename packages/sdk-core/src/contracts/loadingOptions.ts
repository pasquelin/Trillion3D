import { flagSetting, rulesOf, type SettingOptions } from './settingRules.ts'

/**
 * HOW A WORLD SHOWS WHAT IS STILL LOADING (`world.loadingDisplay`; `world.loading` is what a person
 * waits for, the indicator's snapshot): whether its first image waits for the view ahead to load,
 * whether the far world not loaded yet stands in a mist that draws back as it arrives, and whether
 * what arrives after the first image appears by a dither instead of at once.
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
    /** Whether the far world not loaded yet stands in a light mist while the world loads, which
     *  draws back as it arrives: from the nearest box still on its way past what the first image
     *  waited for, in the sky's colour, or the view's background where no atmosphere is shown,
     *  laid over the page's own fog. Loaded, the image is the page's own, to the bit, and the frame
     *  pays nothing for it. Takes `true` or `false`. @defaultValue true */
    loadingMist: flagSetting('loadingMist', true),
    /** Whether a mesh that arrives after the first image appears in a screen-space dither over a
     *  fifth of a second instead of at once: the first image is drawn whole, and a capture and the
     *  views other than the page's show none. Once nothing arrives, no pixel pays for it.
     *  Takes `true` or `false`. @defaultValue true */
    loadingDither: flagSetting('loadingDither', true),
  }))()
/** The field of one setting of the loading. */
export type LoadingField = keyof typeof LOADING_RULES
/** The loading's settings as a host writes them, by their fields: each its value, or nothing for
 *  its default. */
export type LoadingOptions = SettingOptions<typeof LOADING_RULES>
