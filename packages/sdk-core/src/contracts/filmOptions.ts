import {
  ANY_NUMBER as ANY,
  atLeast,
  choiceSetting as choice,
  countSetting as count,
  flagSetting as flag,
  INT32_RANGE,
  integerSetting as integer,
  nonNegativeSetting as nonNegative,
  numberSetting as number,
  rulesOf,
  contextReader,
  type SettingOptions,
  type SettingValues,
} from './settingRules.ts'
import { clamp } from '../../../math/src/scalar/reals.ts'

/**
 * The film effects of a view's display finishing: what a lens and a film do to the image after
 * its exposure and before its curve — the vignette's look, the colour fringe at the corners, the
 * film grain, the tint — and what the display adds to hide its own steps, the dither. Run-time
 * settings, as `./settingRules.ts` says: no compiler job names them. The vignette's strength
 * (`SceneEnvironment.vignette`, 0.4) and the sharpening (`SceneEnvironment.sharpness`) stay the
 * scene's; these are the engine's own, read again at each image by the finishing
 * (`packages/sdk-browser/src/post/finish/`), which draws only the lit image of a view that shows
 * its beauty.
 *
 * Every setting has the reference's default, so with nothing written the image is the reference's:
 * the vignette on, the dither on, the grain, the fringe and the tint off.
 */

/** The shapes of the vignette's falloff: the cosine-fourth law of a lens, and an oval whose edge
 *  is the `vignetteSize` and whose fall is `vignetteSoftness`. */
export const VIGNETTE_TYPES = ['cosineFourthLaw', 'oval'] as const

/** Where the held-out primitives' alpha is composed: before the depth of field, where the translucent
 *  layers are drawn, or after it, with the rest of the post stages. */
const HOLDOUT_LOCATIONS = ['beforeDepthOfField', 'afterDepthOfField'] as const

/** The levels of the colour fringe's quality: none, or the fringe read with three samples. */
const FRINGE_LEVELS = ['off', 'high'] as const

/** The strongest sharpening the tonemapper takes: a scene's own (`SceneEnvironment.sharpness`) and
 *  an override (`tonemapperSharpen`) are read from 0 to it. */
export const SHARPEN_MOST = 10

/**
 * The film settings by field, each with the reference's default.
 *
 * The grain multiplies the exposed linear light by a noise that has a mean of 1, weighted by the
 * light of the pixel (`filmGrainIntensity` is 0, off, by default):
 * - `filmGrainIntensity` (0): the grain's overall strength, 0 draws none; below the top quality it
 *   is read as 0 (`tonemapperQuality`);
 * - `filmGrainIntensityShadows`, `filmGrainIntensityMidtones` and `filmGrainIntensityHighlights`
 *   (1 each): the share of it in the dark, middle and bright pixels; all three 0 draws none;
 * - `filmGrainShadowsMax` (0.09): the luminance up to which a pixel is dark, the weight falling to
 *   nothing there; `filmGrainHighlightsMin` (0.5) and `filmGrainHighlightsMax` (1): the luminances
 *   from which a pixel starts to be bright and from which it is wholly so;
 * - `filmGrainScaleX` and `filmGrainScaleY` (1 each): the size of a grain along each axis; 1 is a
 *   texel of a pixel on an image 1920 wide, and the grain grows with the image;
 * - `filmGrainSequenceLength` (97): the images after which the grain's pattern repeats, a whole
 *   number from 1.
 *
 * The colour fringe moves the red and the green of a pixel toward the centre of the image, by
 * their wavelengths, the blue staying where it is (`chromaticAberration` is 0, off, by default):
 * - `chromaticAberration` (0): the intensity, in percent of the distance to the centre; an
 *   intensity of at most 0.01 draws nothing;
 * - `chromaticAberrationStartOffset` (0), from 0 to 1: how far from the centre along each axis the
 *   fringe starts, 1 the edge of the image; 1 draws nothing;
 * - `chromaticAberrationQuality` (`'high'`): `'off'` draws none whatever the intensity;
 * - `chromaticAberrationMax` (−1): −1 leaves the intensity as it is, 0 or more caps it there, −2
 *   forces an extreme one, 5, to look at the fringe.
 *
 * The vignette's look beside its strength:
 * - `vignetteType` (`'cosineFourthLaw'`, or `'oval'`);
 * - `vignetteColorRed`, `vignetteColorGreen` and `vignetteColorBlue` (0 each, black): the colour
 *   the image darkens toward;
 * - `vignetteCenterX` and `vignetteCenterY` (0.5 each, the middle of the image): where it is
 *   brightest;
 * - `vignetteSizeX` and `vignetteSizeY` (1 each) and `vignetteSoftness` (5): the oval's extent and
 *   how fast it falls to the colour.
 *
 * The tonemapper:
 * - `tonemapperQuality` (5), from 0 to 5: 0 draws no vignette and no grain, under 2 no vignette,
 *   under 4 no grain;
 * - `tonemapperSharpen` (−1): below 0 the scene's sharpness, 0 or more replaces it, read from 0
 *   to 10;
 * - `sceneColorTintRed`, `sceneColorTintGreen` and `sceneColorTintBlue` (1 each): the tint the
 *   scene's colour is multiplied by, the bloom's glow not.
 *
 * The dither adds a triangular noise of one step of the display's channel to the colour shown, so
 * that a smooth gradient does not band: `quantizationDitheringBits` (0): 0 or less takes the step
 * from the display — 1/255 for an 8-bit one —, a number of bits from 1, any whole number, makes the
 * step 1/(2^bits − 1). The dither is always drawn, as the reference always draws it, with a new
 * pattern each image; the step of 32 bits, 2.3e-10, is under what the display holds of a colour:
 * the way to compare images pixel for pixel.
 *
 * The alpha channel: `propagateAlpha` (false). Off, the lit image's alpha carries nothing the post
 * stages read — they take the colour as it is — and the image shown is opaque. On, the alpha is the
 * share of the background the image leaves visible, an inverse opacity: 1 where nothing is drawn, 0
 * on a surface, multiplied by the transmittance of the sky, the fog, the clouds and the translucent
 * layers, carried through the temporal pass, the depth of field, the bloom and the tonemapper and
 * written beside the colour, which is not multiplied by it.
 *
 * The alpha holdout punches holes in that alpha, for an image composed over a backplate:
 * - `primitiveAlphaHoldout` (false): whether the engine supports it at all. It takes effect only
 *   with `propagateAlpha` on (`alphaHoldoutOf`); a translucent layer then adds the share of the
 *   background it holds out, and the translucent layers are drawn once more to accumulate it
 *   (`packages/sdk-browser/src/blend/holdout.ts`);
 * - `translucencyHoldoutLocation` (`'beforeDepthOfField'`): where the accumulated alpha is laid
 *   over the image, before the depth of field or after it.
 * What is held out is the scene's: a surface of blending `'alphaHoldout'`, and the `holdout` of the
 * sky (`SceneAtmosphere.holdout`), of the clouds and of the height fog (`SceneHeightFog.holdout`),
 * each off by default.
 */
export const FILM_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** The film grain's overall strength, 0 by default: none. Takes a finite number of at least 0.
     *  @defaultValue 0 */
    filmGrainIntensity: nonNegative('filmGrainIntensity', 0),
    /** The share of the film grain in the dark pixels (default 1); it is the grain's strength where
     *  the pixel's luminance is under filmGrainShadowsMax. Takes a finite number of at least 0.
     *  @defaultValue 1 */
    filmGrainIntensityShadows: nonNegative('filmGrainIntensityShadows', 1),
    /** The share of the film grain in the pixels between the dark and the bright ones (default 1).
     *  Takes a finite number of at least 0. @defaultValue 1 */
    filmGrainIntensityMidtones: nonNegative('filmGrainIntensityMidtones', 1),
    /** The share of the film grain in the bright pixels (default 1); it is the grain's strength
     *  where the pixel's luminance is over filmGrainHighlightsMax. Takes a finite number of at
     *  least 0. @defaultValue 1 */
    filmGrainIntensityHighlights: nonNegative('filmGrainIntensityHighlights', 1),
    /** The luminance up to which a pixel is dark for the film grain (default 0.09): the dark share
     *  fades out to nothing there. Takes a finite number of at least 0. @defaultValue 0.09 */
    filmGrainShadowsMax: nonNegative('filmGrainShadowsMax', 0.09),
    /** The luminance from which a pixel starts to be bright for the film grain (default 0.5). Takes
     *  a finite number of at least 0. @defaultValue 0.5 */
    filmGrainHighlightsMin: nonNegative('filmGrainHighlightsMin', 0.5),
    /** The luminance from which a pixel is wholly bright for the film grain (default 1); it should
     *  be over filmGrainHighlightsMin. Takes a finite number of at least 0. @defaultValue 1 */
    filmGrainHighlightsMax: nonNegative('filmGrainHighlightsMax', 1),
    /** The width of a film grain, as a multiple of a texel (default 1): a texel is one pixel on an
     *  image 1920 wide, and the grain grows with the image. Takes a finite number of at least 0.
     *  @defaultValue 1 */
    filmGrainScaleX: nonNegative('filmGrainScaleX', 1),
    /** The height of a film grain, as filmGrainScaleX is its width (default 1). Takes a finite
     *  number of at least 0. @defaultValue 1 */
    filmGrainScaleY: nonNegative('filmGrainScaleY', 1),
    /** The number of images after which the film grain's pattern repeats (default 97, preferably a
     *  prime number); a whole number from 1. Takes a whole number of at least 1. @defaultValue
     *  97 */
    filmGrainSequenceLength: count('filmGrainSequenceLength', 97, 1),
    /** The colour fringe's intensity, in percent of the distance to the centre, 0 by default: none.
     *  Takes a finite number of at least 0. @defaultValue 0 */
    chromaticAberration: nonNegative('chromaticAberration', 0),
    /** How far from the centre along each axis the colour fringe starts, from 0, the centre, to 1,
     *  the edge of the image (default 0); 1 draws nothing. Takes a number from 0 to 1.
     *  @defaultValue 0 */
    chromaticAberrationStartOffset: number('chromaticAberrationStartOffset', 0, [0, 1]),
    /** The colour fringe's quality: 'off' draws no fringe whatever its intensity, 'high' (default)
     *  reads three samples a pixel. Takes one of 'off', 'high', true or false. @defaultValue
     *  "high" */
    chromaticAberrationQuality: choice('chromaticAberrationQuality', 'high', FRINGE_LEVELS),
    /** Caps the colour fringe: -1 (default) leaves its intensity as it is, 0 or more caps it there,
     *  -2 forces an extreme one, 5, to look at the fringe. Takes a number of at least -2.
     *  @defaultValue -1 */
    chromaticAberrationMax: number('chromaticAberrationMax', -1, atLeast(-2)),
    /** The shape of the vignette's falloff: 'cosineFourthLaw' (default), the law of a lens, or
     *  'oval', whose edge is vignetteSizeX and vignetteSizeY and whose fall is vignetteSoftness.
     *  Takes one of 'cosineFourthLaw', 'oval'. @defaultValue "cosineFourthLaw" */
    vignetteType: choice('vignetteType', 'cosineFourthLaw', VIGNETTE_TYPES),
    /** The red of the colour the vignette darkens toward (default 0, black). Takes a finite number
     *  of at least 0. @defaultValue 0 */
    vignetteColorRed: nonNegative('vignetteColorRed', 0),
    /** The green of the colour the vignette darkens toward (default 0, black). Takes a finite
     *  number of at least 0. @defaultValue 0 */
    vignetteColorGreen: nonNegative('vignetteColorGreen', 0),
    /** The blue of the colour the vignette darkens toward (default 0, black). Takes a finite number
     *  of at least 0. @defaultValue 0 */
    vignetteColorBlue: nonNegative('vignetteColorBlue', 0),
    /** Where the vignette is brightest along the width (default 0.5, the middle); the cosine-fourth
     *  law moves its centre by this distance from 0.5. @defaultValue 0.5 */
    vignetteCenterX: number('vignetteCenterX', 0.5, ANY),
    /** Where the vignette is brightest along the height (default 0.5, the middle). @defaultValue
     *  0.5 */
    vignetteCenterY: number('vignetteCenterY', 0.5, ANY),
    /** The oval vignette's width (default 1); a smaller one narrows it. Takes a finite number of at
     *  least 0. @defaultValue 1 */
    vignetteSizeX: nonNegative('vignetteSizeX', 1),
    /** The oval vignette's height (default 1). Takes a finite number of at least 0. @defaultValue
     *  1 */
    vignetteSizeY: nonNegative('vignetteSizeY', 1),
    /** How fast the oval vignette falls to its colour (default 5): the oval's light is its
     *  distance's complement to this power. Takes a finite number of at least 0. @defaultValue 5 */
    vignetteSoftness: nonNegative('vignetteSoftness', 5),
    /** The tonemapper's quality, from 0 to 5 (default 5): under 2 the vignette is off, under 4 the
     *  film grain is. Takes a whole number from 0 to 5. @defaultValue 5 */
    tonemapperQuality: integer('tonemapperQuality', 5, [0, 5]),
    /** The tonemapper's sharpening: below 0 (default -1) the scene's own sharpness
     *  (environment.sharpness), 0 or more replaces it, used up to 10 (a value above is clamped to
     *  10); 1 is a unit-gain sharpening. @defaultValue -1 */
    tonemapperSharpen: number('tonemapperSharpen', -1, ANY),
    /** The red of the tint the scene's colour is multiplied by (default 1); the bloom's glow is not
     *  tinted. Takes a finite number of at least 0. @defaultValue 1 */
    sceneColorTintRed: nonNegative('sceneColorTintRed', 1),
    /** The green of the scene's tint (default 1). Takes a finite number of at least 0.
     *  @defaultValue 1 */
    sceneColorTintGreen: nonNegative('sceneColorTintGreen', 1),
    /** The blue of the scene's tint (default 1). Takes a finite number of at least 0. @defaultValue
     *  1 */
    sceneColorTintBlue: nonNegative('sceneColorTintBlue', 1),
    /** The dither that hides the display's steps: a triangular noise of one level of the display's
     *  channel added to the colour shown. Takes a whole number from -2147483648 to 2147483647.
     *  @defaultValue 0 */
    quantizationDitheringBits: integer('quantizationDitheringBits', 0, INT32_RANGE),
    /** Whether the image carries an alpha channel, false by default: the colour is shown opaque and
     *  the alpha is read by nothing. @defaultValue false */
    propagateAlpha: flag('propagateAlpha', false),
    /** Whether the engine supports the alpha holdout, false by default; it takes effect only with
     *  propagateAlpha on. @defaultValue false */
    primitiveAlphaHoldout: flag('primitiveAlphaHoldout', false),
    /** Where the accumulated holdout is laid over the image's alpha: 'beforeDepthOfField'
     *  (default), with the translucent layers, or 'afterDepthOfField', with the post stages. Takes
     *  one of 'beforeDepthOfField', 'afterDepthOfField'. @defaultValue "beforeDepthOfField" */
    translucencyHoldoutLocation: choice(
      'translucencyHoldoutLocation',
      'beforeDepthOfField',
      HOLDOUT_LOCATIONS,
    ),
  }))()
/** Whether the alpha holdout is in effect: the engine supports it and the image carries an alpha
 *  channel (`primitiveAlphaHoldout`, `propagateAlpha`). */
export const alphaHoldoutOf = (
  film: Pick<FilmValues, 'propagateAlpha' | 'primitiveAlphaHoldout'>,
) => film.propagateAlpha && film.primitiveAlphaHoldout
/** The film setting `field` of a runtime's context (`contextReader`): its default where the
 *  context holds none. */
export const readFilmSetting = /* @__PURE__ */ contextReader(FILM_RULES)
/** The field of one film setting. */
export type FilmField = keyof typeof FILM_RULES
/** The film settings as a host writes them, by their fields: each its value, or nothing for its
 *  default. */
export type FilmSettings = SettingOptions<typeof FILM_RULES>
/** The film settings as the engine reads them: every field set. */
export type FilmValues = SettingValues<typeof FILM_RULES>

/** What each quality level below the top writes of the film's settings, the reference's own
 *  levels: no vignette and no grain, and no fringe, at `smooth`; the vignette but no grain and no
 *  fringe at `balanced`; all three at `fine` and at `cinematic`, as at `max`, which writes nothing
 *  (`runtime/qualityLevels.ts`). */
export const FILM_PRESET_LEVELS = {
  smooth: { tonemapperQuality: 0, chromaticAberrationQuality: 'off' },
  balanced: { tonemapperQuality: 2, chromaticAberrationQuality: 'off' },
  fine: { tonemapperQuality: 5, chromaticAberrationQuality: 'high' },
  cinematic: { tonemapperQuality: 5, chromaticAberrationQuality: 'high' },
} as const

/**
 * The sharpening the tonemapper applies: `override` — `tonemapperSharpen` — when 0 or more,
 * else the scene's `sharpness`, read from 0 to `SHARPEN_MOST`.
 */
export const tonemapperSharpness = (override: number, sceneSharpness: number) =>
  clamp(override >= 0 ? override : sceneSharpness, 0, SHARPEN_MOST)
