import {
  choiceSetting as choice,
  contextReader,
  flagSetting as flag,
  integerSetting as integer,
  INT32_RANGE,
  positiveSetting as positive,
  rulesOf,
  type SettingOptions,
  type SettingValues,
} from './settingRules.ts'

/**
 * The run-time settings of the light patterns (`packages/sdk-browser/src/modules/lightPatterns/`):
 * a light that holds a light pattern material (`material.lightPattern`) multiplies its colour, at
 * each point it lights, by what the material gives there. The materials of the scene's lights are
 * drawn once each, into a slot of one atlas, and every consumer reads the atlas by the light's
 * index. Run-time settings, as `./settingRules.ts` says: no compiler job names them, so no manifest
 * carries them; each is read again at each image, and each default is the reference's.
 *
 * `lightPatternAtlas` is the switch of the whole system; the consumers' say which read the
 * atlas — the opaque lighting, the volumetric fog's local lights (its sun always reads it), the
 * bounce's lights, the translucent layers. Past the switch, a consumer is on when it is asked for and the atlas is made
 * only when one of them is.
 */

/** What an atlas texel holds: `'grey'`, one channel in [0, 1], the colour's mean; `'colour'`, three. */
const LIGHT_PATTERN_FORMATS = ['grey', 'colour'] as const

/** The smallest slot, in texels a side: the reference never makes one smaller. */
const LIGHT_PATTERN_SLOT_LEAST = 32
/** The fewest and the most slots an atlas has a side: its slots number the square of its size, 256
 *  at most. */
const LIGHT_PATTERN_SIZE_RANGE = [2, 16] as const

/** The light patterns' settings by field, each with the reference's default:
 *  `lightPatternAtlas` (on) — whether the atlas is made —; `lightPatternSlotResolution` (128) —
 *  texels a side of a slot, at least 32 —; `lightPatternAtlasSize` (4) — slots a side of the atlas,
 *  from 2 to 16, so 16 materials at the default —; `lightPatternMaxLights` (−1, no limit) — the most
 *  lights that read the atlas; a light past it has no light pattern —; `lightPatternFormat`
 *  (`'grey'`); `lightPatternDeferred` (on) — the opaque lighting and the translucent light volume's injection read the atlas —;
 *  `lightPatternFog` (on) — the volumetric fog's lights read it; the sun's, where the atlas holds no slot of it (the setting off,
 *  the atlas not made, a limit that left it out), is drawn into a texture of the fog's own —;
 *  `lightPatternFogSupersample` (2) — the side of that texture over the volume's cells along the sun's most facing axis —;
 *  `lightPatternBounce` (on) — the bounce's lights (the probes' rays, the view probes' scene
 *  traces) read it —; `lightPatternTranslucent` (off) — the translucent layers read it. */
export const LIGHT_PATTERN_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether the light patterns are drawn: a light that wears a light pattern material
     *  multiplies its colour, point by point, by what the material gives there; the materials are
     *  drawn once each into one atlas that the lighting, the volumetric fog and the translucent
     *  layers read. true by default; false draws none and every light shines plain. @defaultValue
     *  true */
    lightPatternAtlas: flag('lightPatternAtlas', true),
    /** The texels a side of an atlas slot, one slot a material, at least 32; 128 by default. Takes
     *  a whole number from 32 to 32768. @defaultValue 128 */
    lightPatternSlotResolution: integer('lightPatternSlotResolution', 128, [
      LIGHT_PATTERN_SLOT_LEAST,
      32768,
    ]),
    /** The slots a side of the atlas, from 2 to 16, so 4 gives 16 materials, the default, and 16
     *  gives 256. Takes a whole number from 2 to 16. @defaultValue 4 */
    lightPatternAtlasSize: integer('lightPatternAtlasSize', 4, LIGHT_PATTERN_SIZE_RANGE),
    /** The most lights that read the atlas, the nearest to the eye kept, a sun counting as at the
     *  eye; a light past it shines plain. -1, the default, no limit. Takes a whole number from -1
     *  to 2147483647. @defaultValue -1 */
    lightPatternMaxLights: integer('lightPatternMaxLights', -1, [-1, INT32_RANGE[1]]),
    /** What an atlas texel holds: 'grey', the default, the mean of the colour, one channel;
     *  'colour', the three channels. Takes one of 'grey', 'colour'. @defaultValue "grey" */
    lightPatternFormat: choice('lightPatternFormat', 'grey', LIGHT_PATTERN_FORMATS),
    /** Whether the lighting of the opaque image and the translucent light volume's injection read the
     *  atlas (diffuse and specular alike); true by default. @defaultValue true */
    lightPatternDeferred: flag('lightPatternDeferred', true),
    /** Whether the volumetric fog's lights read the atlas; true by default. @defaultValue true */
    lightPatternFog: flag('lightPatternFog', true),
    /** The side of the texture the fog's sun light pattern is drawn into, over the volume's cells
     *  along the axis the sun faces most; a number above 0, 2 by default. Takes a finite number
     *  above 0. @defaultValue 2 */
    lightPatternFogSupersample: positive('lightPatternFogSupersample', 2),
    /** Whether the bounce's lights read the atlas, the probes' rays and the view probes' scene
     *  traces: a surface they hit is lit through the light patterns; true by default.
     *  @defaultValue true */
    lightPatternBounce: flag('lightPatternBounce', true),
    /** Whether the translucent layers read the atlas; false by default. @defaultValue false */
    lightPatternTranslucent: flag('lightPatternTranslucent', false),
  }))()
/** The field of one setting of the light patterns. */
export type LightPatternField = keyof typeof LIGHT_PATTERN_RULES
/** The light patterns' settings as a host writes them, by their fields: each its value, or nothing
 *  for its default. */
export type LightPatternOptions = SettingOptions<typeof LIGHT_PATTERN_RULES>
/** The values of the light patterns' settings, resolved. */
export type LightPatternValues = SettingValues<typeof LIGHT_PATTERN_RULES>

/** The atlas the settings make: its slots a side, their size in texels, and the texture's side. The
 *  slot is cut to fit when the whole would pass the device's largest texture (`maxSide`). */
export function lightPatternAtlasShape(
  values: Pick<LightPatternValues, 'lightPatternAtlasSize' | 'lightPatternSlotResolution'>,
  maxSide: number,
) {
  const edge = values.lightPatternAtlasSize
  let slot = values.lightPatternSlotResolution
  if (edge * slot > maxSide) slot = Math.floor(maxSide / edge)
  return { edge, slot, side: edge * slot }
}

/** Each frame's reading of one setting of the light patterns from a runtime's context. */
export const readLightPatternSetting = /* @__PURE__ */ contextReader(LIGHT_PATTERN_RULES)
