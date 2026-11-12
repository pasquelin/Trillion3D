import {
  flagSetting as flag,
  integerSetting as integer,
  numberSetting as number,
  rulesOf,
  ANY_NUMBER,
} from './settingRules.ts'

/**
 * THE VIEW'S SETTINGS OF THE CONTACT SHADOWS (`shadowOptions.ts` lists them with the others): the
 * short ray every lit pixel casts toward a light through the scene's depth, eight steps long, which
 * finds what stands against the surface in the light's way. A light's own settings are
 * `lightContactShadowOptions.ts`'; a pixel of the eye model casts a ray of half a centimetre toward
 * every light, and one of the hair model a ray of a fifth of the screen's half height at its depth toward
 * every light that casts no shadow, whatever the light and the switch say. Run-time settings, as
 * `./settingRules.ts` says; the quality levels write none of them.
 *
 * - `contactShadows` (on): whether the lights cast their rays; off, the lights cast none and the
 *   eye and hair models still cast theirs;
 * - `contactShadowOverrideLength` (−1): a length that replaces every light's `contactShadowLength`
 *   when it is 0 or more, in the unit `contactShadowOverrideLengthInWorldSpace` says (off: screen
 *   units, on: metres); below 0, the lights' own;
 * - `contactShadowOverrideCastingIntensity` (−1, any number): the intensity every light's shadow has
 *   where the ray meets a surface that casts contact shadows, when it is 0 or more; below 0, the
 *   lights' own. The effective intensity is held to 1 (`writeContactShadow`);
 * - `contactShadowOverrideNonCastingIntensity` (−1, any number): the same where the ray meets one
 *   that does not;
 * - `contactShadowMethod` (0): how the lights' rays are cast: 0 the short stochastic ray every lit pixel casts, 1 the screen-space
 *   shadow of a wavefront marched from each pixel toward the light, a texture of the light's own made before the lighting;
 * - `contactShadowBendSurfaceThickness` (0.005): how thick the surface a pixel stands for is taken to be when a ray of the wavefront meets it;
 * - `contactShadowIntensityMode` (0): how the wavefront shadow's intensity is found: 0 by the hit surface's `castContactShadow` flag, 1 by
 *   its depth, from the non-casting intensity to the casting one over a fade, 2 the casting intensity everywhere;
 * - `contactShadowBendMaxLights` (8, 1 to 16): how many lights the wavefront march serves in an image, the suns first then the local lights nearest the eye;
 *   the others cast their stochastic ray. Each costs a layer of the image's size (4 bytes a pixel);
 * - `contactShadowIntensityFadeStart` (1600) and `contactShadowIntensityFadeLength` (800): the depth (centimetres) where that fade
 *   begins and its length, read in mode 1.
 */
export const CONTACT_SHADOW_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether the lights cast contact shadows (true, the default): a ray of eight steps from each
     *  lit pixel toward each light through the scene's depth, which darkens the pixel where
     *  something stands against it in the light's way. @defaultValue true */
    contactShadows: flag('contactShadows', true),
    /** A length, from 0, that replaces the contactShadowLength of every light when it is 0 or more;
     *  below 0, the default of -1, the lights' own. @defaultValue -1 */
    contactShadowOverrideLength: number('contactShadowOverrideLength', -1, ANY_NUMBER),
    /** Whether contactShadowOverrideLength is in metres (true) or in screen units (false, the
     *  default): a share of the screen’s height at the pixel’s depth. @defaultValue false */
    contactShadowOverrideLengthInWorldSpace: flag('contactShadowOverrideLengthInWorldSpace', false),
    /** The intensity every light's contact shadow has where its ray meets a surface that casts
     *  contact shadows (every surface but an eye's and one of an object that sets castContactShadow
     *  to false), when it is 0 or more, held to 1 where it is more; below 0, the default of -1,
     *  each light's own contactShadowCastingIntensity. @defaultValue -1 */
    contactShadowOverrideCastingIntensity: number(
      'contactShadowOverrideCastingIntensity',
      -1,
      ANY_NUMBER,
    ),
    /** The intensity every light's contact shadow has where its ray meets a surface that does not
     *  cast contact shadows (an eye's, or one of an object that sets castContactShadow to false),
     *  when it is 0 or more, held to 1 where it is more; below 0, the default of -1, each light's
     *  own contactShadowNonCastingIntensity. @defaultValue -1 */
    contactShadowOverrideNonCastingIntensity: number(
      'contactShadowOverrideNonCastingIntensity',
      -1,
      ANY_NUMBER,
    ),
    /** How the lights' contact shadows are cast: 0, the default, the short stochastic ray each lit
     *  pixel casts toward the light; 1, the screen-space wavefront shadow, a texture made before
     *  the lighting by marching a wavefront of sixty-four pixels toward each light's place on the
     *  screen (about 60 steps, the first four able to shadow alone, the last eight fading). Takes a
     *  whole number from 0 to 1. @defaultValue 0 */
    contactShadowMethod: integer('contactShadowMethod', 0, [0, 1]),
    /** How thick, from just above 0 to 1, the surface a pixel stands for is taken to be when a ray
     *  of the wavefront shadow meets it, as a share of the depth left between the pixel and the far
     *  plane: 0.005 by default. Takes a number from 0.00001 to 1. @defaultValue 0.005 */
    contactShadowBendSurfaceThickness: number(
      'contactShadowBendSurfaceThickness',
      0.005,
      [0.00001, 1],
    ),
    /** How many lights the wavefront shadow serves in an image, from 1 to 16: 8 by default. Takes a
     *  whole number from 1 to 16. @defaultValue 8 */
    contactShadowBendMaxLights: integer('contactShadowBendMaxLights', 8, [1, 16]),
    /** How the wavefront shadow's intensity is found: 0, the default, by the surface the ray hit
     *  (contactShadowCastingIntensity if its object casts contact shadows, else
     *  contactShadowNonCastingIntensity); 1, by the depth of the shadowed pixel, from the
     *  non-casting intensity to the casting one over contactShadowIntensityFadeLength from
     *  contactShadowIntensityFadeStart; 2, the casting intensity everywhere. Takes a whole number
     *  from 0 to 2. @defaultValue 0 */
    contactShadowIntensityMode: integer('contactShadowIntensityMode', 0, [0, 2]),
    /** The depth, in centimetres, where the wavefront shadow starts fading from the non-casting
     *  intensity to the casting one: 1600 (16 metres) by default. Takes a number from 0 to
     *  1000000000. @defaultValue 1600 */
    contactShadowIntensityFadeStart: number('contactShadowIntensityFadeStart', 1600, [0, 1e9]),
    /** The length, in centimetres, of that fade: 800 (8 metres) by default, above 0. Takes a number
     *  from 0.0001 to 1000000000. @defaultValue 800 */
    contactShadowIntensityFadeLength: number(
      'contactShadowIntensityFadeLength',
      800,
      [0.0001, 1e9],
    ),
  }))()

/** The field of one contact shadow setting of the view. */
export type ContactShadowField = keyof typeof CONTACT_SHADOW_RULES
