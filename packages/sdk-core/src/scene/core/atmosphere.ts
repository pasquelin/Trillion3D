/**
 * THE ATMOSPHERE: A PLANET'S AIR, LIT BY THE SUN, THAT FILLS THE SKY AND HAZES THE DISTANCE.
 *
 * One medium, three gases: the air that scatters blue (Rayleigh), a haze of larger particles that
 * scatters every colour and keeps the light going forward (Mie), and an ozone layer that only
 * absorbs. Their densities fall off with the height above the planet's ground, a sphere whose
 * top is the scene's ground plane (`groundHeight`, 0 by default: the plane `y = 0`). The sun —
 * the directional light flagged `atmosphereSun` — shines through it, and what the air scatters
 * toward the eye is drawn as radiance:
 * - the sky behind every surface, with the sun's disk and the planet's ground below the horizon,
 *   in the HDR image, so exposure, the curve and the temporal resolve treat it as any surface;
 * - the haze over the distance (aerial perspective): a surface at distance `d` reaches the eye as
 *   `L·T + S`, `T` the air's transmittance along the ray and `S` the light it scatters into it,
 *   over the scene's fog when there is one, opaque and transparent surfaces alike;
 * - the sun's own light, tinted by the air it crosses: the sun's illuminance times its
 *   transmittance at the ground, so a low sun reddens what it lights.
 * Where the atmosphere is on, `scene.background` is not shown.
 *
 * UNITS. Distances of the planet are kilometres and its coefficients per kilometre; the scene
 * stays in metres. The light is radiometric as everywhere: the sky's radiance is the sun's
 * illuminance times the scattering integrals (`L = E_sun · ∫ T · σs · phase · dt`, per steradian),
 * the one scale a surface reads — `L = albedo / π · E · cosθ` —, so a sun of 10 lux gives the same
 * sky-to-sun ratio at any intensity.
 *
 * Every field is optional; the defaults are an Earth-like planet. `true` takes them all.
 */
import type { LinearRgb } from '../../contracts/material.ts'
import { sameValues } from '../../../../math/src/matrix/matrixElements.ts'
import { colourOf, refusal } from './fogChecks.ts'
import { isFiniteNumber } from '../../../../math/src/scalar/reals.ts'
import {
  ANY_NUMBER,
  atLeast,
  colourSetting,
  flagSetting,
  linearRgbSetting,
  nonNegativeSetting,
  numberSetting,
  positiveSetting,
  resolveSettings,
  rulesOf,
  vectorSetting,
} from '../../contracts/settingRules.ts'

/** The ozone layer: a tent of absorbing gas, `peak` of its density at `altitude`, down to none
 *  `width` below and above it. */
export interface SceneOzoneLayer {
  /** Height of the densest air of the layer, kilometres. */
  altitude: number
  /** Distance from the peak to where the layer ends, kilometres. */
  width: number
  /** Density at the peak, a share of the absorption coefficient; 1 by default. */
  peak: number
}

/** What a scene declares of its atmosphere; each field absent takes `ATMOSPHERE_DEFAULTS`'s. */
export interface SceneAtmosphere {
  /** Radius of the planet in kilometres. Takes a finite number above 0. @defaultValue 6360 */
  planetRadius?: number
  /** Thickness of the air above the ground in kilometres. Takes a finite number above 0.
   *  @defaultValue 60 */
  height?: number
  /** Height in scene metres of the planet's ground: its top meets the scene there. @defaultValue
   *  0 */
  groundHeight?: number
  /** Where on the ground plane the planet's top stands, [x, z] in scene metres, the sphere's centre
   *  under it: [0, 0], the default, puts the top at the world's origin; with groundHeight it places
   *  the planet whole, its top at (x, groundHeight, z), and a planet whose centre is to stand at a
   *  place is given that place with a groundHeight its radius over it. Takes an array of 2 finite
   *  numbers. @defaultValue [0, 0] */
  groundPosition?: readonly [number, number]
  /** The planet's ground colour below the horizon, linear: the share of light it bounces. Takes an
   *  array of 3 finite numbers, each of at least 0. @defaultValue [0.402, 0.402, 0.402] */
  groundAlbedo?: LinearRgb
  /** Rayleigh scattering at the ground, per kilometre and per colour channel. Takes an array of 3
   *  finite numbers, each of at least 0. @defaultValue [0.005802, 0.013558, 0.0331] */
  rayleighScattering?: LinearRgb
  /** Height in kilometres over which the Rayleigh density falls by a factor e. Takes a finite
   *  number above 0. @defaultValue 8 */
  rayleighScaleHeight?: number
  /** Mie scattering at the ground, per kilometre and per colour channel. Takes an array of 3 finite
   *  numbers, each of at least 0. @defaultValue [0.003996, 0.003996, 0.003996] */
  mieScattering?: LinearRgb
  /** Mie absorption at the ground, per kilometre and per colour channel. Takes an array of 3 finite
   *  numbers, each of at least 0. @defaultValue [0.000444, 0.000444, 0.000444] */
  mieAbsorption?: LinearRgb
  /** How much the haze keeps the light forward, from -0.999 to 0.999: 0 spreads it evenly, a
   *  negative value keeps it backward. Takes a number from -0.999 to 0.999. @defaultValue 0.8 */
  mieAnisotropy?: number
  /** Height in kilometres over which the Mie density falls by a factor e. Takes a finite number
   *  above 0. @defaultValue 1.2 */
  mieScaleHeight?: number
  /** Ozone absorption at the layer's peak, per kilometre and per colour channel. Takes an array of
   *  3 finite numbers, each of at least 0. @defaultValue [0.00065, 0.001881, 0.000085] */
  ozoneAbsorption?: LinearRgb
  /** Where the ozone lies. */
  ozoneLayer?: SceneOzoneLayer
  /** Multiplier of the light scattered more than once, in [0, 100]. Takes a number from 0 to 100.
   *  @defaultValue 1 */
  multiScatteringFactor?: number
  /** Multiplier of the sky's radiance per colour channel; the sky only, not the haze. Takes an
   *  array of 3 finite numbers, each of at least 0. @defaultValue [1, 1, 1] */
  skyLuminanceFactor?: LinearRgb
  /** Multiplier of the radiance scattered into the sky and the haze, per colour channel. Takes an
   *  array of 3 finite numbers, each of at least 0. @defaultValue [1, 1, 1] */
  skyAndAerialPerspectiveLuminanceFactor?: LinearRgb
  /** Scale of the distance the haze builds up over: more is hazier. Takes a finite number of at
   *  least 0. @defaultValue 1 */
  aerialPerspectiveDistanceScale?: number
  /** Distance from the eye in kilometres before which a surface is not hazed. Takes a finite number
   *  of at least 0. @defaultValue 0.1 */
  aerialPerspectiveStartDepth?: number
  /** Share of the sky's light the scene's fog takes on as its own colour. Takes a finite number of
   *  at least 0. @defaultValue 1 */
  heightFogContribution?: number
  /** Lowest elevation in degrees the sun's transmittance is read at: a sun below it is lit as if it
   *  stood there. Takes a number from -90 to 90. @defaultValue -90 */
  minSunElevation?: number
  /** Scale of the samples the air is marched with, from 0.25: below 1 cheaper and coarser, above 1
   *  finer, up to the caps the quality settings give the marches (atmosphereSamplesMax,
   *  skyTableSamplesMax, aerialSamplesPerSlice). Takes a number of at least 0.25. @defaultValue
   *  1 */
  sampleCountScale?: number
  /** Whether the sky, the sun's disk and the haze are drawn in the view the camera sees; off, the
   *  air draws nothing there — the sky is black, the fog alone over it, and the surfaces and the
   *  clouds are not hazed — while the light the air gives (the sun's, tinted by it) and what the
   *  sky light captures of it are unchanged. @defaultValue true */
  inMainView?: boolean
  /** Whether the sky holds its light out: drawn black, a hole punched in the image's alpha by its
   *  coverage, and the haze on the surfaces and the clouds adding no light, where the alpha holdout
   *  is in effect (primitiveAlphaHoldout, propagateAlpha). @defaultValue false */
  holdout?: boolean
}

/** An atmosphere with every field set. */
export type ResolvedAtmosphere = Required<SceneAtmosphere> & { ozoneLayer: SceneOzoneLayer }

/** The least scale of the march's samples. */
const LEAST_SAMPLE_SCALE = 0.25
/** What each channel of a coefficient or a scale takes: a finite number of at least 0, as
 *  `validateSceneAtmosphere` holds it (`colourOf`). */
const LINEAR_RANGE = /* @__PURE__ */ atLeast(0)

/**
 * The atmosphere's fields by rule (`../../contracts/settingRules.ts`), the ozone layer's apart
 * (`OZONE_LAYER_RULES`): each its kind — the ground's albedo a colour a person picks
 * (`colourSetting`), the scattering and absorption coefficients and the luminance factors linear
 * per-channel quantities no picker holds (`linearRgbSetting`), the planet's place two plain
 * numbers —, its default, an Earth-like planet, and the range
 * `validateSceneAtmosphere` holds it to. The anisotropy's open `(−1, 1)` is held off its ends by the
 * 0.999 the reference's slider stops at: no value the rule takes is refused. The one source of the
 * defaults (`ATMOSPHERE_DEFAULTS`) and of the kinds the schema publishes (`../../llm/skySchema.ts`).
 */
export const ATMOSPHERE_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Radius of the planet in kilometres. Takes a finite number above 0. @defaultValue 6360 */
    planetRadius: positiveSetting('planetRadius', 6360),
    /** Thickness of the air above the ground in kilometres. Takes a finite number above 0.
     *  @defaultValue 60 */
    height: positiveSetting('height', 60),
    /** Height in scene metres of the planet's ground: its top meets the scene there. @defaultValue
     *  0 */
    groundHeight: numberSetting('groundHeight', 0, ANY_NUMBER),
    /** Where on the ground plane the planet's top stands, [x, z] in scene metres, the sphere's
     *  centre under it: [0, 0], the default, puts the top at the world's origin; with groundHeight
     *  it places the planet whole, its top at (x, groundHeight, z), and a planet whose centre is to
     *  stand at a place is given that place with a groundHeight its radius over it. Takes an array
     *  of 2 finite numbers. @defaultValue [0, 0] */
    groundPosition: vectorSetting('groundPosition', [0, 0]),
    /** The planet's ground colour below the horizon, linear: the share of light it bounces. Takes
     *  an array of 3 finite numbers, each of at least 0. @defaultValue [0.402, 0.402, 0.402] */
    groundAlbedo: colourSetting('groundAlbedo', [0.402, 0.402, 0.402]),
    /** Rayleigh scattering at the ground, per kilometre and per colour channel. Takes an array of 3
     *  finite numbers, each of at least 0. @defaultValue [0.005802, 0.013558, 0.0331] */
    rayleighScattering: linearRgbSetting(
      'rayleighScattering',
      [0.005802, 0.013558, 0.0331],
      LINEAR_RANGE,
    ),
    /** Height in kilometres over which the Rayleigh density falls by a factor e. Takes a finite
     *  number above 0. @defaultValue 8 */
    rayleighScaleHeight: positiveSetting('rayleighScaleHeight', 8),
    /** Mie scattering at the ground, per kilometre and per colour channel. Takes an array of 3
     *  finite numbers, each of at least 0. @defaultValue [0.003996, 0.003996, 0.003996] */
    mieScattering: linearRgbSetting('mieScattering', [0.003996, 0.003996, 0.003996], LINEAR_RANGE),
    /** Mie absorption at the ground, per kilometre and per colour channel. Takes an array of 3
     *  finite numbers, each of at least 0. @defaultValue [0.000444, 0.000444, 0.000444] */
    mieAbsorption: linearRgbSetting('mieAbsorption', [0.000444, 0.000444, 0.000444], LINEAR_RANGE),
    /** How much the haze keeps the light forward, from -0.999 to 0.999: 0 spreads it evenly, a
     *  negative value keeps it backward. Takes a number from -0.999 to 0.999. @defaultValue 0.8 */
    mieAnisotropy: numberSetting('mieAnisotropy', 0.8, [-0.999, 0.999]),
    /** Height in kilometres over which the Mie density falls by a factor e. Takes a finite number
     *  above 0. @defaultValue 1.2 */
    mieScaleHeight: positiveSetting('mieScaleHeight', 1.2),
    /** Ozone absorption at the layer's peak, per kilometre and per colour channel. Takes an array
     *  of 3 finite numbers, each of at least 0. @defaultValue [0.00065, 0.001881, 0.000085] */
    ozoneAbsorption: linearRgbSetting(
      'ozoneAbsorption',
      [0.00065, 0.001881, 0.000085],
      LINEAR_RANGE,
    ),
    /** Multiplier of the light scattered more than once, in [0, 100]. Takes a number from 0 to 100.
     *  @defaultValue 1 */
    multiScatteringFactor: numberSetting('multiScatteringFactor', 1, [0, 100]),
    /** Multiplier of the sky's radiance per colour channel; the sky only, not the haze. Takes an
     *  array of 3 finite numbers, each of at least 0. @defaultValue [1, 1, 1] */
    skyLuminanceFactor: linearRgbSetting('skyLuminanceFactor', [1, 1, 1], LINEAR_RANGE),
    /** Multiplier of the radiance scattered into the sky and the haze, per colour channel. Takes an
     *  array of 3 finite numbers, each of at least 0. @defaultValue [1, 1, 1] */
    skyAndAerialPerspectiveLuminanceFactor: linearRgbSetting(
      'skyAndAerialPerspectiveLuminanceFactor',
      [1, 1, 1],
      LINEAR_RANGE,
    ),
    /** Scale of the distance the haze builds up over: more is hazier. Takes a finite number of at
     *  least 0. @defaultValue 1 */
    aerialPerspectiveDistanceScale: nonNegativeSetting('aerialPerspectiveDistanceScale', 1),
    /** Distance from the eye in kilometres before which a surface is not hazed. Takes a finite
     *  number of at least 0. @defaultValue 0.1 */
    aerialPerspectiveStartDepth: nonNegativeSetting('aerialPerspectiveStartDepth', 0.1),
    /** Share of the sky's light the scene's fog takes on as its own colour. Takes a finite number
     *  of at least 0. @defaultValue 1 */
    heightFogContribution: nonNegativeSetting('heightFogContribution', 1),
    /** Lowest elevation in degrees the sun's transmittance is read at: a sun below it is lit as if
     *  it stood there. Takes a number from -90 to 90. @defaultValue -90 */
    minSunElevation: numberSetting('minSunElevation', -90, [-90, 90]),
    /** Scale of the samples the air is marched with, from 0.25: below 1 cheaper and coarser, above
     *  1 finer, up to the caps the quality settings give the marches (atmosphereSamplesMax,
     *  skyTableSamplesMax, aerialSamplesPerSlice). Takes a number of at least 0.25. @defaultValue
     *  1 */
    sampleCountScale: numberSetting('sampleCountScale', 1, atLeast(LEAST_SAMPLE_SCALE)),
    /** Whether the sky, the sun's disk and the haze are drawn in the view the camera sees; off, the
     *  air draws nothing there — the sky is black, the fog alone over it, and the surfaces and the
     *  clouds are not hazed — while the light the air gives (the sun's, tinted by it) and what the
     *  sky light captures of it are unchanged. @defaultValue true */
    inMainView: flagSetting('inMainView', true),
    /** Whether the sky holds its light out: drawn black, a hole punched in the image's alpha by its
     *  coverage, and the haze on the surfaces and the clouds adding no light, where the alpha
     *  holdout is in effect (primitiveAlphaHoldout, propagateAlpha). @defaultValue false */
    holdout: flagSetting('holdout', false),
  }))()

/** The ozone layer's fields by rule, each a number of at least 0. */
export const OZONE_LAYER_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Height in kilometres of the densest air of the layer. Takes a finite number of at least 0.
     *  @defaultValue 25 */
    altitude: nonNegativeSetting('altitude', 25),
    /** Distance in kilometres from the peak to where the layer ends. Takes a finite number of at
     *  least 0. @defaultValue 15 */
    width: nonNegativeSetting('width', 15),
    /** Density at the peak, a share of the absorption coefficient. Takes a finite number of at
     *  least 0. @defaultValue 1 */
    peak: nonNegativeSetting('peak', 1),
  }))()

/** The atmosphere of a scene that sets none of a field: its rules' defaults. */
const ATMOSPHERE_DEFAULTS: ResolvedAtmosphere = /* @__PURE__ */ (() =>
  Object.freeze({
    ...resolveSettings(ATMOSPHERE_RULES, {}),
    ozoneLayer: Object.freeze(resolveSettings(OZONE_LAYER_RULES, {})),
  }) as unknown as ResolvedAtmosphere)()

const refuse = /* @__PURE__ */ refusal('atmosphere')

/** The numeric fields a limit applies to. */
type NumberField = Exclude<
  keyof SceneAtmosphere,
  | 'ozoneLayer'
  | 'groundAlbedo'
  | 'groundHeight'
  | 'groundPosition'
  | 'inMainView'
  | 'holdout'
  | LinearField
>

/** A number the field must hold: inside `[min, max]`, or strictly inside `(min, max)` when `open`;
 *  the field's default when it is absent. */
function number(
  atmosphere: SceneAtmosphere,
  field: NumberField,
  min: number,
  max = Infinity,
  open = false,
) {
  const value = atmosphere[field] ?? (ATMOSPHERE_DEFAULTS[field] as number)
  const inside = open ? value > min && value < max : value >= min && value <= max
  if (!isFiniteNumber(value) || !inside)
    refuse(`${field} must be in ${open ? `(${min}, ${max})` : `[${min}, ${max}]`}`, atmosphere)
  return value
}

/** A number the field must hold: above 0. */
const positive = (atmosphere: SceneAtmosphere, field: NumberField) =>
  number(atmosphere, field, 0, Infinity, true)

type LinearField =
  | 'rayleighScattering'
  | 'mieScattering'
  | 'mieAbsorption'
  | 'ozoneAbsorption'
  | 'skyLuminanceFactor'
  | 'skyAndAerialPerspectiveLuminanceFactor'

/** A colour of three finite numbers ≥ 0; the field's default when it is absent. */
function colour(atmosphere: SceneAtmosphere, field: LinearField | 'groundAlbedo'): LinearRgb {
  return colourOf(atmosphere[field] ?? ATMOSPHERE_DEFAULTS[field], field, atmosphere, refuse)
}

/** The scale of the march's samples, from `LEAST_SAMPLE_SCALE` with no upper bound. */
function sampleScale(atmosphere: SceneAtmosphere) {
  return number(atmosphere, 'sampleCountScale', LEAST_SAMPLE_SCALE)
}

/** The ozone layer, its fields set. */
function ozone(atmosphere: SceneAtmosphere): SceneOzoneLayer {
  const layer = { ...ATMOSPHERE_DEFAULTS.ozoneLayer, ...atmosphere.ozoneLayer }
  if (!isFiniteNumber(layer.altitude) || layer.altitude < 0)
    refuse('ozoneLayer.altitude must be ≥ 0', atmosphere)
  if (!isFiniteNumber(layer.width) || layer.width < 0)
    refuse('ozoneLayer.width must be ≥ 0', atmosphere)
  if (!isFiniteNumber(layer.peak) || layer.peak < 0)
    refuse('ozoneLayer.peak must be ≥ 0', atmosphere)
  return layer
}

/**
 * Checks an atmosphere and returns it with every field set, a copy: the radius, the height and the
 * scale heights above 0, the anisotropy strictly inside `(−1, 1)`, the haze's start ≥ 0, the colours
 * three finite numbers ≥ 0, the multi-scattering factor in `[0, 100]`. `true` is every default.
 * A height under 0.1 km is read as 0.1 (`atmosphereOptics.ts`). The anisotropy keeps its open bound
 * because the phase function (`hgPhase`) divides `1 − g²` by `(1 + g² + 2 g cosθ)^1.5`: at `|g| = 1`
 * both are 0 along the axis, a 0/0 that is no light; every other value, a haze that scatters back
 * (`g < 0`) among them, is drawn.
 */
export function validateSceneAtmosphere(value: SceneAtmosphere | true): ResolvedAtmosphere {
  const atmosphere: SceneAtmosphere = value === true ? {} : value
  if (typeof atmosphere !== 'object' || atmosphere === null)
    refuse('expects true or an object of settings', value)
  if (!isFiniteNumber(atmosphere.groundHeight ?? 0))
    refuse('groundHeight must be finite', atmosphere)
  if (typeof (atmosphere.inMainView ?? true) !== 'boolean')
    refuse('inMainView must be true or false', atmosphere)
  if (typeof (atmosphere.holdout ?? false) !== 'boolean')
    refuse('holdout must be true or false', atmosphere)
  const place = atmosphere.groundPosition ?? ATMOSPHERE_DEFAULTS.groundPosition
  if (!Array.isArray(place) || place.length !== 2 || !place.every(isFiniteNumber))
    refuse('groundPosition must be two finite numbers, [x, z]', atmosphere)
  return {
    planetRadius: positive(atmosphere, 'planetRadius'),
    height: positive(atmosphere, 'height'),
    groundHeight: atmosphere.groundHeight ?? ATMOSPHERE_DEFAULTS.groundHeight,
    groundPosition: [place[0], place[1]],
    groundAlbedo: colour(atmosphere, 'groundAlbedo'),
    rayleighScattering: colour(atmosphere, 'rayleighScattering'),
    rayleighScaleHeight: positive(atmosphere, 'rayleighScaleHeight'),
    mieScattering: colour(atmosphere, 'mieScattering'),
    mieAbsorption: colour(atmosphere, 'mieAbsorption'),
    mieAnisotropy: number(atmosphere, 'mieAnisotropy', -1, 1, true),
    mieScaleHeight: positive(atmosphere, 'mieScaleHeight'),
    ozoneAbsorption: colour(atmosphere, 'ozoneAbsorption'),
    ozoneLayer: ozone(atmosphere),
    multiScatteringFactor: number(atmosphere, 'multiScatteringFactor', 0, 100),
    skyLuminanceFactor: colour(atmosphere, 'skyLuminanceFactor'),
    skyAndAerialPerspectiveLuminanceFactor: colour(
      atmosphere,
      'skyAndAerialPerspectiveLuminanceFactor',
    ),
    aerialPerspectiveDistanceScale: number(atmosphere, 'aerialPerspectiveDistanceScale', 0),
    aerialPerspectiveStartDepth: number(atmosphere, 'aerialPerspectiveStartDepth', 0),
    heightFogContribution: number(atmosphere, 'heightFogContribution', 0),
    minSunElevation: number(atmosphere, 'minSunElevation', -90, 90),
    sampleCountScale: sampleScale(atmosphere),
    inMainView: atmosphere.inMainView ?? ATMOSPHERE_DEFAULTS.inMainView,
    holdout: atmosphere.holdout ?? ATMOSPHERE_DEFAULTS.holdout,
  }
}

/** Every number of an atmosphere, in a fixed order: what two atmospheres are compared by. */
const valuesOf = (a: ResolvedAtmosphere) => [
  a.planetRadius,
  a.height,
  a.groundHeight,
  ...a.groundPosition,
  ...a.groundAlbedo,
  ...a.rayleighScattering,
  a.rayleighScaleHeight,
  ...a.mieScattering,
  ...a.mieAbsorption,
  a.mieAnisotropy,
  a.mieScaleHeight,
  ...a.ozoneAbsorption,
  a.ozoneLayer.altitude,
  a.ozoneLayer.width,
  a.ozoneLayer.peak,
  a.multiScatteringFactor,
  ...a.skyLuminanceFactor,
  ...a.skyAndAerialPerspectiveLuminanceFactor,
  a.aerialPerspectiveDistanceScale,
  a.aerialPerspectiveStartDepth,
  a.heightFogContribution,
  a.minSunElevation,
  a.sampleCountScale,
  a.inMainView ? 1 : 0,
  a.holdout ? 1 : 0,
]

/** True when two validated atmospheres, or their absence, are the same air. */
export function sameSceneAtmosphere(
  a: ResolvedAtmosphere | undefined,
  b: ResolvedAtmosphere | undefined,
) {
  if (a === b) return true
  return !!a && !!b && sameValues(valuesOf(a), valuesOf(b))
}
