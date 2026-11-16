import { flagSetting as flag, nonNegativeSetting as nonNegative, rulesOf } from './settingRules.ts'

/**
 * THE TRANSLUCENT OBJECT SHADOWS: the per-object shadows a translucent surface casts into a light's shadow, a Fourier series of the
 * opacity along the light, added into two float atlases and read back where the light's shadow is projected
 * (`packages/sdk-browser/src/modules/shadows/perObject/`). A blended surface that asks its shadow (`Material.transparentShadow`)
 * casts one under any shadow maps, by its opacity alone; the volumetric ones are cast into the classic maps (`shadowVirtualEnable` off).
 * Four settings, one place each:
 *
 * - the view's, `translucentObjectShadows` (off): the project switch of the volumetric shadows. Off, with no surface that asks its
 *   shadow, no object shadow is made: no pass, no resource; off, the programs of the translucent surfaces hold none of its code (a
 *   surface that asks its shadow does not read it back);
 * - the light's, `castTranslucentShadows` (on, `Light`, `SceneLight`): the light lets translucent surfaces cast into its shadow;
 * - the object's, `castVolumetricTranslucentShadow` (off, `Object3D`): the object casts a volumetric translucent shadow; it needs the
 *   object to cast a dynamic shadow;
 * - the material's (`Material`): `translucentShadowDensityScale` (0.5) makes its shadow more or less opaque than its opacity
 *   says; `translucentShadowStartOffset` (100 cm) moves where its shadow starts along the light; and, read by the surface from the
 *   sun's shadow of its own object, `translucentSelfShadowDensityScale` (2), `translucentSelfShadowSecondDensityScale` (10),
 *   `translucentSelfShadowSecondOpacity` (0), `translucentBackscatteringExponent` (30) and `translucentMultipleScatteringExtinction`
 *   (1, 0.833, 0.588).
 *
 * Run-time settings, as `./settingRules.ts` says; the quality levels write none of them.
 */
export const TRANSLUCENT_OBJECT_SHADOW_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether translucent objects cast shadows of their own opacity (false, the default): for each
     *  light with classic shadow maps (shadowVirtualEnable off) that sets castTranslucentShadows,
     *  each object that sets castVolumetricTranslucentShadow and casts a dynamic shadow is drawn
     *  from the light into two float atlases that hold a Fourier series of its opacity along the
     *  light, which the light's shadow reads to darken what lies behind the object by the opacity
     *  it crosses (times the material's translucentShadowDensityScale). @defaultValue false */
    translucentObjectShadows: flag('translucentObjectShadows', false),
  }))()

/** The field of the view's translucent object shadow setting. */
export type TranslucentObjectShadowField = keyof typeof TRANSLUCENT_OBJECT_SHADOW_RULES

/** The object's setting: whether it casts a volumetric translucent shadow. */
export const OBJECT_TRANSLUCENT_SHADOW_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether the object casts a volumetric translucent shadow, a shadow of its translucent
     *  surfaces' opacity into the classic shadow maps of the lights that let translucent surfaces
     *  cast (`translucentObjectShadows`); `false` by default. @defaultValue false */
    castVolumetricTranslucentShadow: flag('castVolumetricTranslucentShadow', false),
  }))()

/** @internal The light's setting: whether it lets translucent surfaces cast into its shadow; on. */
export const LIGHT_TRANSLUCENT_SHADOW_DEFAULT = true

/** The material's settings: the density of the shadow its surfaces cast, a scale on its opacity, the start offset of that shadow along the light (centimetres), and
 *  what the surface reads of its own shadow when the sun's is drawn for it: the scale on the density it crosses, a second gradient (its scale and its weight), the exponent
 *  of the backscattering lobe of a subsurface surface, and the extinction the density is divided by, per channel. */
export const MATERIAL_TRANSLUCENT_SHADOW_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** The scale on the opacity of the shadow the surface casts when its object casts a volumetric
     *  translucent shadow (`castVolumetricTranslucentShadow`): above 1 darker than the opacity
     *  says, below 1 lighter; 0.5 by default; none (`undefined`) is drawn at the default. Takes a
     *  finite number of at least 0. @defaultValue 0.5 */
    translucentShadowDensityScale: nonNegative('translucentShadowDensityScale', 0.5),
    /** Where the shadow the surface casts as a translucent object shadow starts along the light, in
     *  centimetres; 100 by default; none (`undefined`) is drawn at the default. Takes a finite
     *  number of at least 0. @defaultValue 100 */
    translucentShadowStartOffset: nonNegative('translucentShadowStartOffset', 100),
    /** The scale on the density of its object's shadow a surface reads of the sun's, when it lights
     *  from the translucent light volume; 2 by default; none (`undefined`) is drawn at the default.
     *  Takes a finite number of at least 0. @defaultValue 2 */
    translucentSelfShadowDensityScale: nonNegative('translucentSelfShadowDensityScale', 2),
    /** The scale of the second gradient laid in the shadowed part of its self shadow; 10 by
     *  default; none (`undefined`) is drawn at the default. Takes a finite number of at least 0.
     *  @defaultValue 10 */
    translucentSelfShadowSecondDensityScale: nonNegative(
      'translucentSelfShadowSecondDensityScale',
      10,
    ),
    /** The weight of that second gradient, 0 to 1; 0 by default; none (`undefined`) is drawn at the
     *  default. Takes a finite number of at least 0. @defaultValue 0 */
    translucentSelfShadowSecondOpacity: nonNegative('translucentSelfShadowSecondOpacity', 0),
    /** The exponent of the lobe a subsurface surface scatters the sun back by, tighter and brighter
     *  as it grows; 30 by default; none (`undefined`) is drawn at the default. Takes a finite
     *  number of at least 0. @defaultValue 30 */
    translucentBackscatteringExponent: nonNegative('translucentBackscatteringExponent', 30),
  }))()

/** The extinction the density a surface reads of its own shadow is divided by, per channel, when it sets none. */
export const TRANSLUCENT_MULTIPLE_SCATTERING_EXTINCTION_DEFAULT = [1, 0.833, 0.588] as const
