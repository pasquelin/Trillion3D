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
 * The run-time settings of the light functions (`packages/sdk-browser/src/modules/lightFunctions/`):
 * a light that holds a light function material (`material.lightFunction`) multiplies its colour, at
 * each point it lights, by what the material gives there. The materials of the scene's lights are
 * drawn once each, into a slot of one atlas, and every consumer reads the atlas by the light's
 * index. Run-time settings, as `./settingRules.ts` says: no compiler job names them, so no manifest
 * carries them; each is read again at each image, and each default is the reference's.
 *
 * `lightFunctionAtlas` is the switch of the whole system; the consumers' say which read the
 * atlas — the opaque lighting, the volumetric fog's local lights (its sun always reads it), the
 * bounce's lights, the translucent layers. Past the switch, a consumer is on when it is asked for and the atlas is made
 * only when one of them is.
 */

/** What an atlas texel holds: `'grey'`, one channel in [0, 1], the colour's mean; `'colour'`, three. */
const LIGHT_FUNCTION_FORMATS = ['grey', 'colour'] as const

/** The smallest slot, in texels a side: the reference never makes one smaller. */
const LIGHT_FUNCTION_SLOT_LEAST = 32
/** The fewest and the most slots an atlas has a side: its slots number the square of its size, 256
 *  at most. */
const LIGHT_FUNCTION_SIZE_RANGE = [2, 16] as const

/** The light functions' settings by field, each with the reference's default:
 *  `lightFunctionAtlas` (on) — whether the atlas is made —; `lightFunctionSlotResolution` (128) —
 *  texels a side of a slot, at least 32 —; `lightFunctionAtlasSize` (4) — slots a side of the atlas,
 *  from 2 to 16, so 16 materials at the default —; `lightFunctionMaxLights` (−1, no limit) — the most
 *  lights that read the atlas; a light past it has no light function —; `lightFunctionFormat`
 *  (`'grey'`); `lightFunctionDeferred` (on) — the opaque lighting and the translucency volume's injection read the atlas —;
 *  `lightFunctionFog` (on) — the volumetric fog's lights read it; the sun's, where the atlas holds no slot of it (the setting off,
 *  the atlas not made, a limit that left it out), is drawn into a texture of the fog's own —;
 *  `lightFunctionFogSupersample` (2) — the side of that texture over the volume's cells along the sun's most facing axis —;
 *  `lightFunctionBounce` (on) — the bounce's lights (the probes' rays, the screen probes' scene
 *  traces) read it —; `lightFunctionTranslucent` (off) — the translucent layers read it. */
export const LIGHT_FUNCTION_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether the light functions are drawn: a light that wears a light function material
     *  multiplies its colour, point by point, by what the material gives there; the materials are
     *  drawn once each into one atlas that the lighting, the volumetric fog and the translucent
     *  layers read. true by default; false draws none and every light shines plain. @defaultValue
     *  true */
    lightFunctionAtlas: flag('lightFunctionAtlas', true),
    /** The texels a side of an atlas slot, one slot a material, at least 32; 128 by default. Takes
     *  a whole number from 32 to 32768. @defaultValue 128 */
    lightFunctionSlotResolution: integer('lightFunctionSlotResolution', 128, [
      LIGHT_FUNCTION_SLOT_LEAST,
      32768,
    ]),
    /** The slots a side of the atlas, from 2 to 16, so 4 gives 16 materials, the default, and 16
     *  gives 256. Takes a whole number from 2 to 16. @defaultValue 4 */
    lightFunctionAtlasSize: integer('lightFunctionAtlasSize', 4, LIGHT_FUNCTION_SIZE_RANGE),
    /** The most lights that read the atlas, the nearest to the eye kept, a sun counting as at the
     *  eye; a light past it shines plain. -1, the default, no limit. Takes a whole number from -1
     *  to 2147483647. @defaultValue -1 */
    lightFunctionMaxLights: integer('lightFunctionMaxLights', -1, [-1, INT32_RANGE[1]]),
    /** What an atlas texel holds: 'grey', the default, the mean of the colour, one channel;
     *  'colour', the three channels. Takes one of 'grey', 'colour'. @defaultValue "grey" */
    lightFunctionFormat: choice('lightFunctionFormat', 'grey', LIGHT_FUNCTION_FORMATS),
    /** Whether the lighting of the opaque image and the translucency volume's injection read the
     *  atlas (diffuse and specular alike); true by default. @defaultValue true */
    lightFunctionDeferred: flag('lightFunctionDeferred', true),
    /** Whether the volumetric fog's lights read the atlas; true by default. @defaultValue true */
    lightFunctionFog: flag('lightFunctionFog', true),
    /** The side of the texture the fog's sun light function is drawn into, over the volume's cells
     *  along the axis the sun faces most; a number above 0, 2 by default. Takes a finite number
     *  above 0. @defaultValue 2 */
    lightFunctionFogSupersample: positive('lightFunctionFogSupersample', 2),
    /** Whether the bounce's lights read the atlas, the probes' rays and the screen probes' scene
     *  traces: a surface they hit is lit through the light functions; true by default.
     *  @defaultValue true */
    lightFunctionBounce: flag('lightFunctionBounce', true),
    /** Whether the translucent layers read the atlas; false by default. @defaultValue false */
    lightFunctionTranslucent: flag('lightFunctionTranslucent', false),
  }))()
/** The field of one setting of the light functions. */
export type LightFunctionField = keyof typeof LIGHT_FUNCTION_RULES
/** The light functions' settings as a host writes them, by their fields: each its value, or nothing
 *  for its default. */
export type LightFunctionOptions = SettingOptions<typeof LIGHT_FUNCTION_RULES>
/** The values of the light functions' settings, resolved. */
export type LightFunctionValues = SettingValues<typeof LIGHT_FUNCTION_RULES>

/** The atlas the settings make: its slots a side, their size in texels, and the texture's side. The
 *  slot is cut to fit when the whole would pass the device's largest texture (`maxSide`). */
export function lightFunctionAtlasShape(
  values: Pick<LightFunctionValues, 'lightFunctionAtlasSize' | 'lightFunctionSlotResolution'>,
  maxSide: number,
) {
  const edge = values.lightFunctionAtlasSize
  let slot = values.lightFunctionSlotResolution
  if (edge * slot > maxSide) slot = Math.floor(maxSide / edge)
  return { edge, slot, side: edge * slot }
}

/** Each frame's reading of one setting of the light functions from a runtime's context. */
export const readLightFunctionSetting = /* @__PURE__ */ contextReader(LIGHT_FUNCTION_RULES)
