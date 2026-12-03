import {
  ANY_NUMBER as ANY,
  choiceSetting as choice,
  flagSetting as flag,
  INT32_RANGE,
  integerSetting as integer,
  nonNegativeSetting as nonNegative,
  nonZeroSetting as nonZero,
  numberSetting as number,
  positiveSetting as positive,
  rulesOf,
  type SettingOptions,
  type SettingValues,
} from './settingRules.ts'

/**
 * How the display turns the light of a view into the colours it shows: the film's own response
 * curve, the white balance, the colour grading of the dark, middle and bright parts, the
 * correction of the display, and the table (the LUT) the curve and the grading are baked into once
 * and read by every pixel. Run-time settings, as `./settingRules.ts` says: no compiler job names
 * them. The view reads them again at each image (`packages/sdk-browser/src/lighting/toneLut.ts`),
 * and bakes the table again only when one of them, or the scene's display curve, changed.
 *
 * Every setting has a default, so with nothing written the colours are the film
 * curve's own: no white balance, no grade, the table 32 texels a side addressed by a logarithm of
 * the light. The grade and the curve's own settings shape the film curve — the scene's `filmic`
 * display curve (`SceneEnvironment.toneMapping`) —; the grade, the white balance, the table and
 * the display's correction apply to every curve a scene may choose but `none`, which shows the
 * light as it is. The curve's expansion of a bright colour's gamut, its blue correction and its
 * amount belong to the film curve alone.
 *
 * The scene's `filmic` display curve has two methods (`tonemappingMethod`): the film curve and
 * the standard output transform of the film industry's colour system (`'standardAces'`), which the
 * film curve's own settings do not shape.
 */

/** How the temperature and the tint are read: as the white the scene was lit by, which is taken
 *  to white (`whiteBalance`), or as the colour of the light the image is turned toward
 *  (`colorTemperature`). */
const TEMPERATURE_TYPES = ['whiteBalance', 'colorTemperature'] as const
/** The method of the scene's `filmic` display curve: the film curve, or the standard output
 *  transform of the film industry's colour system. */
const TONEMAPPING_METHODS = ['filmic', 'standardAces'] as const
/** The curve that turns display-linear light into the display's value: the method's own — the sRGB
 *  one for the film curve, the power 2.4 for the standard output transform —, the sRGB one, or the
 *  power 2.4 of a studio display. */
const SDR_EOTFS = ['default', 'srgb', 'bt1886'] as const
/** How a light is addressed in the table: by a logarithm of it, or by the perceptual quantizer of
 *  a high-range display. */
const COLOUR_TABLE_SHAPERS = ['log', 'pq'] as const

/** What a grade does, in the order the grade applies them. */
const GRADE_OPERATIONS = ['Saturation', 'Contrast', 'Gamma', 'Gain', 'Offset'] as const
/** The parts of the light a grade is set for: all of it, or the dark, the middle and the bright
 *  parts, each applied over the whole one. */
const GRADE_ZONES = ['', 'Shadows', 'Midtones', 'Highlights'] as const
/** The four numbers of a grade: a share for the red, the green and the blue, and one for all
 *  three. */
const GRADE_CHANNELS = ['Red', 'Green', 'Blue', 'Master'] as const
type GradeOperation = (typeof GRADE_OPERATIONS)[number]
export type GradeZone = (typeof GRADE_ZONES)[number]
type GradeChannel = (typeof GRADE_CHANNELS)[number]
/** The field of one number of one grade: `colorSaturationRed`, `colorGainShadowsMaster`, … */
export type GradeField = `color${GradeOperation}${GradeZone}${GradeChannel}`

/** Every number of the grade, as its operation, zone, channel and field: zone by zone, operation by
 *  operation, channel by channel — the order of the grade's vectors in the baking's uniform, the
 *  zone times five plus the operation, four numbers each. */
export const GRADE_FIELDS = /* @__PURE__ */ GRADE_ZONES.flatMap((zone) =>
  GRADE_OPERATIONS.flatMap((operation) =>
    GRADE_CHANNELS.map((channel) => ({
      operation,
      zone,
      channel,
      field: `color${operation}${zone}${channel}` as GradeField,
    })),
  ),
)

/** What a grade operation leaves a colour as it is: an offset adds 0, the rest scale by 1. */
const gradeDefault = (operation: GradeOperation) => (operation === 'Offset' ? 0 : 1)

/** The number rule of the field `F`: the one type of a generated field's rule. */
type NumberRule<F extends string> = ReturnType<typeof number<F>>

/**
 * The grade's fields as declarations, in the order of `GRADE_FIELDS`: what the colour settings,
 * the world's `colorGrading` and a camera's post-process read each grade field's comment from — the
 * mirror of its meaning (`GRADE_MEANINGS`), which `scripts/sdkApi/rule-meanings.ts` writes. Every
 * field of `GradeField` is held whether it is listed here or not (the base lists them all).
 */
interface GradeWords extends Record<GradeField, unknown> {
  /** saturation, all the light, red. @defaultValue 1 */
  colorSaturationRed: unknown
  /** saturation, all the light, green. @defaultValue 1 */
  colorSaturationGreen: unknown
  /** saturation, all the light, blue. @defaultValue 1 */
  colorSaturationBlue: unknown
  /** saturation, all the light, master. @defaultValue 1 */
  colorSaturationMaster: unknown
  /** contrast, all the light, red. @defaultValue 1 */
  colorContrastRed: unknown
  /** contrast, all the light, green. @defaultValue 1 */
  colorContrastGreen: unknown
  /** contrast, all the light, blue. @defaultValue 1 */
  colorContrastBlue: unknown
  /** contrast, all the light, master. @defaultValue 1 */
  colorContrastMaster: unknown
  /** gamma, all the light, red. @defaultValue 1 */
  colorGammaRed: unknown
  /** gamma, all the light, green. @defaultValue 1 */
  colorGammaGreen: unknown
  /** gamma, all the light, blue. @defaultValue 1 */
  colorGammaBlue: unknown
  /** gamma, all the light, master. @defaultValue 1 */
  colorGammaMaster: unknown
  /** gain, all the light, red. @defaultValue 1 */
  colorGainRed: unknown
  /** gain, all the light, green. @defaultValue 1 */
  colorGainGreen: unknown
  /** gain, all the light, blue. @defaultValue 1 */
  colorGainBlue: unknown
  /** gain, all the light, master. @defaultValue 1 */
  colorGainMaster: unknown
  /** offset, all the light, red. @defaultValue 0 */
  colorOffsetRed: unknown
  /** offset, all the light, green. @defaultValue 0 */
  colorOffsetGreen: unknown
  /** offset, all the light, blue. @defaultValue 0 */
  colorOffsetBlue: unknown
  /** offset, all the light, master. @defaultValue 0 */
  colorOffsetMaster: unknown
  /** saturation, dark part, red. @defaultValue 1 */
  colorSaturationShadowsRed: unknown
  /** saturation, dark part, green. @defaultValue 1 */
  colorSaturationShadowsGreen: unknown
  /** saturation, dark part, blue. @defaultValue 1 */
  colorSaturationShadowsBlue: unknown
  /** saturation, dark part, master. @defaultValue 1 */
  colorSaturationShadowsMaster: unknown
  /** contrast, dark part, red. @defaultValue 1 */
  colorContrastShadowsRed: unknown
  /** contrast, dark part, green. @defaultValue 1 */
  colorContrastShadowsGreen: unknown
  /** contrast, dark part, blue. @defaultValue 1 */
  colorContrastShadowsBlue: unknown
  /** contrast, dark part, master. @defaultValue 1 */
  colorContrastShadowsMaster: unknown
  /** gamma, dark part, red. @defaultValue 1 */
  colorGammaShadowsRed: unknown
  /** gamma, dark part, green. @defaultValue 1 */
  colorGammaShadowsGreen: unknown
  /** gamma, dark part, blue. @defaultValue 1 */
  colorGammaShadowsBlue: unknown
  /** gamma, dark part, master. @defaultValue 1 */
  colorGammaShadowsMaster: unknown
  /** gain, dark part, red. @defaultValue 1 */
  colorGainShadowsRed: unknown
  /** gain, dark part, green. @defaultValue 1 */
  colorGainShadowsGreen: unknown
  /** gain, dark part, blue. @defaultValue 1 */
  colorGainShadowsBlue: unknown
  /** gain, dark part, master. @defaultValue 1 */
  colorGainShadowsMaster: unknown
  /** offset, dark part, red. @defaultValue 0 */
  colorOffsetShadowsRed: unknown
  /** offset, dark part, green. @defaultValue 0 */
  colorOffsetShadowsGreen: unknown
  /** offset, dark part, blue. @defaultValue 0 */
  colorOffsetShadowsBlue: unknown
  /** offset, dark part, master. @defaultValue 0 */
  colorOffsetShadowsMaster: unknown
  /** saturation, middle part, red. @defaultValue 1 */
  colorSaturationMidtonesRed: unknown
  /** saturation, middle part, green. @defaultValue 1 */
  colorSaturationMidtonesGreen: unknown
  /** saturation, middle part, blue. @defaultValue 1 */
  colorSaturationMidtonesBlue: unknown
  /** saturation, middle part, master. @defaultValue 1 */
  colorSaturationMidtonesMaster: unknown
  /** contrast, middle part, red. @defaultValue 1 */
  colorContrastMidtonesRed: unknown
  /** contrast, middle part, green. @defaultValue 1 */
  colorContrastMidtonesGreen: unknown
  /** contrast, middle part, blue. @defaultValue 1 */
  colorContrastMidtonesBlue: unknown
  /** contrast, middle part, master. @defaultValue 1 */
  colorContrastMidtonesMaster: unknown
  /** gamma, middle part, red. @defaultValue 1 */
  colorGammaMidtonesRed: unknown
  /** gamma, middle part, green. @defaultValue 1 */
  colorGammaMidtonesGreen: unknown
  /** gamma, middle part, blue. @defaultValue 1 */
  colorGammaMidtonesBlue: unknown
  /** gamma, middle part, master. @defaultValue 1 */
  colorGammaMidtonesMaster: unknown
  /** gain, middle part, red. @defaultValue 1 */
  colorGainMidtonesRed: unknown
  /** gain, middle part, green. @defaultValue 1 */
  colorGainMidtonesGreen: unknown
  /** gain, middle part, blue. @defaultValue 1 */
  colorGainMidtonesBlue: unknown
  /** gain, middle part, master. @defaultValue 1 */
  colorGainMidtonesMaster: unknown
  /** offset, middle part, red. @defaultValue 0 */
  colorOffsetMidtonesRed: unknown
  /** offset, middle part, green. @defaultValue 0 */
  colorOffsetMidtonesGreen: unknown
  /** offset, middle part, blue. @defaultValue 0 */
  colorOffsetMidtonesBlue: unknown
  /** offset, middle part, master. @defaultValue 0 */
  colorOffsetMidtonesMaster: unknown
  /** saturation, bright part, red. @defaultValue 1 */
  colorSaturationHighlightsRed: unknown
  /** saturation, bright part, green. @defaultValue 1 */
  colorSaturationHighlightsGreen: unknown
  /** saturation, bright part, blue. @defaultValue 1 */
  colorSaturationHighlightsBlue: unknown
  /** saturation, bright part, master. @defaultValue 1 */
  colorSaturationHighlightsMaster: unknown
  /** contrast, bright part, red. @defaultValue 1 */
  colorContrastHighlightsRed: unknown
  /** contrast, bright part, green. @defaultValue 1 */
  colorContrastHighlightsGreen: unknown
  /** contrast, bright part, blue. @defaultValue 1 */
  colorContrastHighlightsBlue: unknown
  /** contrast, bright part, master. @defaultValue 1 */
  colorContrastHighlightsMaster: unknown
  /** gamma, bright part, red. @defaultValue 1 */
  colorGammaHighlightsRed: unknown
  /** gamma, bright part, green. @defaultValue 1 */
  colorGammaHighlightsGreen: unknown
  /** gamma, bright part, blue. @defaultValue 1 */
  colorGammaHighlightsBlue: unknown
  /** gamma, bright part, master. @defaultValue 1 */
  colorGammaHighlightsMaster: unknown
  /** gain, bright part, red. @defaultValue 1 */
  colorGainHighlightsRed: unknown
  /** gain, bright part, green. @defaultValue 1 */
  colorGainHighlightsGreen: unknown
  /** gain, bright part, blue. @defaultValue 1 */
  colorGainHighlightsBlue: unknown
  /** gain, bright part, master. @defaultValue 1 */
  colorGainHighlightsMaster: unknown
  /** offset, bright part, red. @defaultValue 0 */
  colorOffsetHighlightsRed: unknown
  /** offset, bright part, green. @defaultValue 0 */
  colorOffsetHighlightsGreen: unknown
  /** offset, bright part, blue. @defaultValue 0 */
  colorOffsetHighlightsBlue: unknown
  /** offset, bright part, master. @defaultValue 0 */
  colorOffsetHighlightsMaster: unknown
}

/** The grade's twenty vectors of four numbers, one number a field (`GradeField`). */
const GRADE_RULES = /* @__PURE__ */ (() =>
  Object.fromEntries(
    GRADE_FIELDS.map(({ operation, field }) => [
      field,
      number(field, gradeDefault(operation), ANY),
    ]),
  ) as {
    // Over the described fields' own keys, never the names alone: each keeps its comment there.
    readonly [F in keyof GradeWords as F extends GradeField ? F : never]-?: NumberRule<F>
  })()

/**
 * The colour settings by field, each with its default.
 *
 * The method of the scene's `filmic` display curve: `tonemappingMethod` (`'filmic'`), the film
 * curve below, or `'standardAces'`, the standard output transform of the film industry's colour
 * system, in which the light is multiplied by `acesSceneColourGain` (1.5) first. The
 * transform has two versions, `acesVersion`: 2 (default), a perceptual model of the colour (hue,
 * colourfulness, lightness) whose tone scale is fitted to a 100-nit display, whose chroma is
 * compressed with the lightness and whose colours outside the display's gamut are pulled in along
 * lines of constant hue; and 1, the earlier one, which works on the colour's three channels — a
 * glow on dark saturated colours, a pull of the reds by hue, a desaturation, the tone scale of a
 * display of 1000 nits, of which the 100 an sRGB display shows are kept — and which
 * `acesGamutCompression` (0, from 0 to 1) can precede by that share of a compression of the
 * colours past the gamut's edge; version 2 does not read it. The white balance, the expansion of
 * the gamut and the grade apply to both; the film curve's settings, the blue correction, the
 * correction's polynomial and the display gamma's ratio belong to the film curve alone.
 *
 * The film curve, applied to the light after its expansion to a wider gamut and before its blue
 * correction is undone:
 * - `filmSlope` (0.88, any number but 0), `filmToe` (0.55), `filmShoulder` (0.26), `filmBlackClip` (0) and
 *   `filmWhiteClip` (0.04): the slope of the straight run in log luminance, how much of the range
 *   the toe and the shoulder bend over, and how far the black and the white are lifted;
 * - `blueCorrection` (0.6), from 0 to 1: how far saturated blues are pulled toward the centre of
 *   the working gamut before the curve and given back after it;
 * - `expandGamut` (1), from 0: how far a bright, saturated colour is carried toward a wider gamut
 *   before the curve; 0 expands none;
 * - `toneCurveAmount` (1), from 0: how much of the curve is mixed into the colour; 0 and
 *   `expandGamut` 0 take the curve away.
 *
 * The white balance, applied to the light first:
 * - `temperatureType` (`'whiteBalance'`): how the next two are read;
 * - `whiteTemperature` (6500) in kelvins and `whiteTint` (0), from −1, green, to 1, magenta: the
 *   white the light is taken for; 6500 and a tint of 0 leave the light as it is.
 *
 * The grade of the colour, by zone, in the working gamut: each of `colorSaturation`,
 * `colorContrast`, `colorGamma`, `colorGain` and `colorOffset` is a vector of four numbers —
 * `Red`, `Green`, `Blue` and `Master`, the share the three together are multiplied by, or an offset
 * adds — set for all the light (`colorSaturationRed`), or for its dark (`colorSaturationShadowsRed`),
 * middle (`…Midtones…`) and bright (`…Highlights…`) parts, which multiply the whole one's. A
 * saturation of 1 leaves the colour, a contrast and a gamma of 1 and a gain of 1 and an offset of
 * 0 too (the defaults), a saturation of 0 takes it to its luminance. The parts are told by the
 * luminance: `colorCorrectionShadowsMax` (0.09) is where the dark part fades out,
 * `colorCorrectionHighlightsMin` (0.5) and `colorCorrectionHighlightsMax` (1) where the bright part
 * starts and where it is whole; the middle is what is left of both.
 *
 * The correction of the colour the curve gives, in the display's linear light, a polynomial that
 * takes 0 to `colorMin` (0), 0.5 to `colorMid` (0.5) and 1 to `colorMax` (1), each read from
 * −10 to 10; the defaults make it the identity. `applyColorGrading` (on) turns the grade, the white
 * balance, the curve's settings and these off, to the defaults, when `false`.
 *
 * The display: `displayGamma` (2.2) the gamma it is taken to have, whose ratio to 2.2 is a power
 * on the film curve's colour (2.2 changes nothing); `tonemapperGamma` (0): 0 keeps the transfer,
 * above 0 the colour is shown through that power's inverse in place of the sRGB curve, a number
 * under 1 read as 1 — no transfer at all, the linear light as the display value; `sdrInverseEotf`
 * (`'default'`): the curve that takes the display-linear colour to its value — `'srgb'`, the sRGB
 * curve, or `'bt1886'`, the power 2.4 —, the method's own where `'default'`: sRGB for the film
 * curve, the power 2.4 for the standard output transform.
 *
 * The table: `lutSize` (32), the texels a side of the cube the colour is baked into and read
 * from, from 2 and with no other limit than the largest 3D texture the device makes — the cube is
 * baked at that side — and the memory the view may hold, which counts the cube (4 bytes a texel,
 * 8 where the device has no storage textures of a 10-bit format: 128 KiB at 32, 64 MiB at 256, twice that); `colourTableShaper` (`'log'`): how a light addresses the cube, by its
 * logarithm or by the perceptual quantizer (`'pq'`, which the `cinematic` quality level writes,
 * with a table of 64 texels a side: `COLOR_GRADING_PRESET_LEVELS`).
 */
export const COLOR_GRADING_RULES = /* @__PURE__ */ (() => ({
  ...rulesOf({
    /** How the scene's 'filmic' display curve turns light into colour: 'filmic' (default), the film
     *  curve; or 'standardAces', the standard output transform of the film industry's colour
     *  system, which the film curve's settings, the correction's polynomial and the display gamma's
     *  ratio do not shape. Takes one of 'filmic', 'standardAces'. @defaultValue "filmic" */
    tonemappingMethod: choice('tonemappingMethod', 'filmic', TONEMAPPING_METHODS),
    /** The factor the light is multiplied by before the standard output transform, from 0 (default
     *  1.5); only the method 'standardAces' reads it. Takes a finite number of at least 0.
     *  @defaultValue 1.5 */
    acesSceneColourGain: nonNegative('acesSceneColourGain', 1.5),
    /** The version of the standard output transform, 1 or 2 (default 2): 2 works on the colour's
     *  hue, colourfulness and lightness; 1, the earlier one, on its three channels, with the tone
     *  scale of a 1000-nit display cut at the 100 an sRGB display shows. Takes a whole number from
     *  1 to 2. @defaultValue 2 */
    acesVersion: integer('acesVersion', 2, [1, 2]),
    /** How much of a compression of the colours past the gamut's edge version 1 of the standard
     *  output transform applies first, from 0 to 1 (default 0, none); version 2 does not read it.
     *  Takes a number from 0 to 1. @defaultValue 0 */
    acesGamutCompression: number('acesGamutCompression', 0, [0, 1]),
    /** The film curve's slope in log luminance, the steepness of its straight run, any number but 0
     *  (default 0.88). Takes a number but 0. @defaultValue 0.88 */
    filmSlope: nonZero('filmSlope', 0.88, 'a number but 0'),
    /** How much of the range the film curve's toe bends over, the dark end (default 0.55); above
     *  0.8 middle grey lies on the straight run. @defaultValue 0.55 */
    filmToe: number('filmToe', 0.55, ANY),
    /** How much of the range the film curve's shoulder bends over, the bright end (default 0.26).
     *  @defaultValue 0.26 */
    filmShoulder: number('filmShoulder', 0.26, ANY),
    /** How far the film curve lifts its black (default 0). @defaultValue 0 */
    filmBlackClip: number('filmBlackClip', 0, ANY),
    /** How far the film curve lifts its white above 1 (default 0.04). @defaultValue 0.04 */
    filmWhiteClip: number('filmWhiteClip', 0.04, ANY),
    /** How far saturated blues are pulled toward the centre of the working gamut before the film
     *  curve and given back after it, from 0 to 1 (default 0.6). Takes a number from 0 to 1.
     *  @defaultValue 0.6 */
    blueCorrection: number('blueCorrection', 0.6, [0, 1]),
    /** How far a bright saturated colour is carried toward a wider gamut before the film curve,
     *  from 0: 0 expands none (default 1). Takes a finite number of at least 0. @defaultValue 1 */
    expandGamut: nonNegative('expandGamut', 1),
    /** How much of the film curve is mixed into the colour, from 0 (default 1); 0, with expandGamut
     *  0, takes the curve away. Takes a finite number of at least 0. @defaultValue 1 */
    toneCurveAmount: nonNegative('toneCurveAmount', 1),
    /** How whiteTemperature and whiteTint are read: 'whiteBalance' (default), the white the scene
     *  was lit by, which is taken to white; or 'colorTemperature', the colour of the light the
     *  image is turned toward. Takes one of 'whiteBalance', 'colorTemperature'. @defaultValue
     *  "whiteBalance" */
    temperatureType: choice('temperatureType', 'whiteBalance', TEMPERATURE_TYPES),
    /** The white balance's temperature in kelvins (default 6500, which with a tint of 0 leaves the
     *  light as it is). @defaultValue 6500 */
    whiteTemperature: number('whiteTemperature', 6500, ANY),
    /** The white balance's tint, from -1, green, to 1, magenta (default 0). @defaultValue 0 */
    whiteTint: number('whiteTint', 0, ANY),
    /** The luminance up to which the light is dark for the grade (default 0.09): the dark part
     *  fades out to nothing there. @defaultValue 0.09 */
    colorCorrectionShadowsMax: number('colorCorrectionShadowsMax', 0.09, ANY),
    /** The luminance from which the light starts to be bright for the grade (default 0.5).
     *  @defaultValue 0.5 */
    colorCorrectionHighlightsMin: number('colorCorrectionHighlightsMin', 0.5, ANY),
    /** The luminance from which the light is wholly bright for the grade (default 1); it should be
     *  over colorCorrectionHighlightsMin. @defaultValue 1 */
    colorCorrectionHighlightsMax: number('colorCorrectionHighlightsMax', 1, ANY),
    /** Where 0 is taken to after the film curve, in the display's linear light, from -10 to 10
     *  (default 0): above 0 a grey is added to the darks, below it more dark values become black.
     *  Takes a number from -10 to 10. @defaultValue 0 */
    colorMin: number('colorMin', 0, [-10, 10]),
    /** Where 0.5 is taken to after the film curve, from -10 to 10 (default 0.5): like a gamma,
     *  lower darkens the middle tones, higher brightens them. Takes a number from -10 to 10.
     *  @defaultValue 0.5 */
    colorMid: number('colorMid', 0.5, [-10, 10]),
    /** Where 1 is taken to after the film curve, from -10 to 10 (default 1): lower darkens the
     *  highlights, higher carries more colours to white. Takes a number from -10 to 10.
     *  @defaultValue 1 */
    colorMax: number('colorMax', 1, [-10, 10]),
    /** Whether the white balance, the grade, the film curve's settings and the correction apply
     *  (default true); false shows them at their defaults. @defaultValue true */
    applyColorGrading: flag('applyColorGrading', true),
    /** The gamma the display is taken to have (default 2.2): its ratio to 2.2 is a power on the
     *  film curve's colour; 2.2 changes nothing. Takes a number above 0. @defaultValue 2.2 */
    displayGamma: positive('displayGamma', 2.2, 'a number above 0'),
    /** A gamma the colour is shown through in place of the sRGB curve (default 0, which keeps the
     *  transfer); a number under 1 is read as 1, no transfer at all. Takes a finite number of at
     *  least 0. @defaultValue 0 */
    tonemapperGamma: nonNegative('tonemapperGamma', 0),
    /** The curve that takes the display-linear colour to its value: 'default' (default), the
     *  method's own — sRGB for the film curve, the power 2.4 for 'standardAces' —, 'srgb', or
     *  'bt1886', the power 2.4 of a studio display. Takes one of 'default', 'srgb', 'bt1886'.
     *  @defaultValue "default" */
    sdrInverseEotf: choice('sdrInverseEotf', 'default', SDR_EOTFS),
    /** The texels a side of the cube the colour is baked into once and every pixel reads (default
     *  32), a whole number from 2: a larger cube follows the curve more closely, costs more to bake
     *  and holds 4 bytes a texel of the view's memory (8 where the device has no storage textures
     *  of a 10-bit format), up to the largest 3D texture the device makes. Takes a whole number
     *  from 2 to 2147483647. @defaultValue 32 */
    lutSize: integer('lutSize', 32, [2, INT32_RANGE[1]]),
    /** How a light addresses the cube: 'log' (default), by its logarithm, or 'pq', by the
     *  perceptual quantizer of a high-range display. Takes one of 'log', 'pq'. @defaultValue
     *  "log" */
    colourTableShaper: choice('colourTableShaper', 'log', COLOUR_TABLE_SHAPERS),
  }),
  ...GRADE_RULES,
}))()
/** What the quality levels write of the colour settings: only `cinematic` does, a table of 64 texels a
 *  side addressed by the perceptual quantizer; every other level leaves the table of 32 texels
 *  addressed by a logarithm, the defaults (`runtime/qualityLevels.ts`). */
export const COLOR_GRADING_PRESET_LEVELS = {
  cinematic: { lutSize: 64, colourTableShaper: 'pq' },
} as const
/** The field of one colour setting. */
export type ColorGradingField = keyof typeof COLOR_GRADING_RULES
/** The colour settings as a host writes them, by their fields: each its value, or nothing for its
 *  default. */
export type ColorGradingSettings = SettingOptions<typeof COLOR_GRADING_RULES>
/** The colour settings as the engine reads them: every field set. */
export type ColorGradingValues = SettingValues<typeof COLOR_GRADING_RULES>
