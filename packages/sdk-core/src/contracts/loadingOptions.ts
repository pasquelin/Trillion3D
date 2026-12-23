import { flagSetting, rulesOf, type SettingOptions } from './settingRules.ts'

/**
 * HOW A WORLD SHOWS WHAT IS STILL LOADING (`world.loadingDisplay`; `world.loading` is what a person
 * waits for, the indicator's snapshot): whether its first image waits for the view ahead to load,
 * whether the far world not loaded yet stands in a mist that draws back as it arrives, and whether
 * what arrives after the first image appears by a dither instead of at once, and whether the
 * byte ranges it reads are kept for the next visit.
 * Run-time settings, as `./settingRules.ts` says, read by the next frame or the next read; the
 * quality levels write none of them. Each acts while the world loads alone: loaded, the image is
 * the page's own.
 */
export const LOADING_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether the first image waits for the view ahead to load; off, every image is shown as soon
     *  as it is drawn, the world filling in on screen. @defaultValue true */
    loadingVeil: flagSetting('loadingVeil', true),
    /** Whether the far world not loaded yet stands in a light mist while the world loads, which
     *  draws back as it arrives, in the sky's colour or the view's background, laid over the page's
     *  own fog; loaded, the image is the page's own; a capture and a world in reference mode show
     *  none. @defaultValue true */
    loadingMist: flagSetting('loadingMist', true),
    /** Whether a mesh that arrives after the first image appears in a screen-space dither over a
     *  fifth of a second instead of at once; the first image, a capture, the views other than the
     *  page's and a world in reference mode show none. @defaultValue true */
    loadingDither: flagSetting('loadingDither', true),
    /** Whether the byte ranges the world reads are kept in the origin's storage while their server
     *  marks them fresh, so that the next visit reads them from there; bounded, the oldest let go
     *  first; off, nothing is kept or read from there. @defaultValue true */
    loadingRangeStore: flagSetting('loadingRangeStore', true),
  }))()
/** The field of one setting of the loading. */
export type LoadingField = keyof typeof LOADING_RULES
/** The loading's settings as a host writes them, by their fields: each its value, or nothing for
 *  its default. */
export type LoadingOptions = SettingOptions<typeof LOADING_RULES>
