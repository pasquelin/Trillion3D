import {
  contextReader,
  flagSetting as flag,
  integerSetting as integer,
  rulesOf,
  type SettingOptions,
} from './settingRules.ts'

/**
 * The run-time settings of the lights: whether they shine at all, then those of the simple lights
 * (`../scene/light/simpleLights.ts`), the lights the host hands to an image that the scene does not hold (a
 * particle's, an effect's). Run-time settings, as `./settingRules.ts` says: no compiler job names them; each is
 * read again at each image.
 *
 * - `directLights` (on): whether the scene's lights — the suns and the lamps — and the simple lights light the
 *   image; off, the light buffer the passes read holds none of them, so no list of lights, no shadow map and no
 *   pass of a light is encoded, and the image holds the sky light, the emission and the light that bounces of
 *   them alone; the lights stay declared and shine again once it is back on;
 * - `allowCheapLights` (on): whether the simple lights are taken at all; off, an image lights nothing by them;
 * - `hairSimpleLights` (on): whether the hair strands are lit by the simple lights;
 * - `sampledSimpleLights` (1): which simple lights the sampled lighting takes, where a view lights with it: 0 none (the classic pass lights them all), 1 those
 *   whose entry says `allowSampledLighting` (none, unless it does), 2 all.
 */
export const SIMPLE_LIGHT_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether the scene's lights, the suns and the lamps, and the simple lights light the image;
     *  true by default. @defaultValue true */
    directLights: flag('directLights', true),
    /** Whether the simple lights the host hands to an image (particle and effect lights the scene
     *  does not hold) are taken; true by default. @defaultValue true */
    allowCheapLights: flag('allowCheapLights', true),
    /** Whether the hair strands are lit by the simple lights; true by default. @defaultValue
     *  true */
    hairSimpleLights: flag('hairSimpleLights', true),
    /** Which simple lights the sampled lighting takes, where a view lights with it: 0 none (the
     *  classic pass lights them all), 1 the ones whose entry sets allowSampledLighting (the
     *  default; an entry allows none by default, so none), 2 all. Takes a whole number from 0 to 2.
     *  @defaultValue 1 */
    sampledSimpleLights: integer('sampledSimpleLights', 1, [0, 2]),
  }))()

/** The field of one setting of the simple lights. */
export type SimpleLightField = keyof typeof SIMPLE_LIGHT_RULES
/** The simple lights' settings as a host writes them, by their fields: each its value, or nothing for its default. */
export type SimpleLightOptions = SettingOptions<typeof SIMPLE_LIGHT_RULES>

/** Each frame's reading of one setting of the simple lights from a runtime's context. */
export const readSimpleLightSetting = /* @__PURE__ */ contextReader(SIMPLE_LIGHT_RULES)
