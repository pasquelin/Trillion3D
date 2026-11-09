import type { SceneAtmosphere, SceneOzoneLayer } from '../scene/core/atmosphere.ts'
import type {
  SceneFogDirectional,
  SceneHeightFog,
  SceneSkyLightScattering,
} from '../scene/core/fogHeight.ts'

/** What each field of a scene's atmosphere means (`SceneAtmosphere`,
 *  `../scene/core/atmosphere.ts`). */
export const ATMOSPHERE_MEANINGS: Readonly<Record<keyof SceneAtmosphere, string>> = {
  planetRadius: 'Radius of the planet in kilometres.',
  height: 'Thickness of the air above the ground in kilometres.',
  groundHeight: "Height in scene metres of the planet's ground: its top meets the scene there.",
  groundPosition:
    "Where on the ground plane the planet's top stands, [x, z] in scene metres: the sphere's centre lies under it.",
  groundAlbedo: "The planet's ground colour below the horizon: the share of light it bounces.",
  rayleighScattering: 'Rayleigh scattering at the ground, per kilometre and per colour channel.',
  rayleighScaleHeight: 'Height in kilometres over which the Rayleigh density falls by a factor e.',
  mieScattering: 'Mie scattering at the ground, per kilometre and per colour channel.',
  mieAbsorption: 'Mie absorption at the ground, per kilometre and per colour channel.',
  mieAnisotropy: 'How much the haze keeps the light forward, from 0 to 0.999: 0 spreads it evenly.',
  mieScaleHeight: 'Height in kilometres over which the Mie density falls by a factor e.',
  ozoneAbsorption: "Ozone absorption at the layer's peak, per kilometre and per colour channel.",
  ozoneLayer: 'Where the ozone lies: its altitude, its width and its peak density.',
  multiScatteringFactor: 'Multiplier of the light scattered more than once, in [0, 100].',
  skyLuminanceFactor:
    "Multiplier of the sky's radiance per colour channel; the sky only, not the haze.",
  skyAndAerialPerspectiveLuminanceFactor:
    'Multiplier of the radiance scattered into the sky and the haze, per colour channel.',
  aerialPerspectiveDistanceScale: 'Scale of the distance the haze builds up over: more is hazier.',
  aerialPerspectiveStartDepth:
    'Distance from the eye in kilometres before which a surface is not hazed.',
  heightFogContribution: "Share of the sky's light the scene's fog takes on as its own colour.",
  minSunElevation:
    "Lowest elevation in degrees the sun's transmittance is read at: a sun below it is lit as if it stood there.",
  sampleCountScale:
    'Scale of the samples the air is marched with, from 0.25: below 1 cheaper and coarser, above 1 finer, up to the quality caps.',
  inMainView:
    "Whether the sky, the sun's disk and the haze are drawn in the view the camera sees; off, the sky is black and nothing is hazed, and the light the air gives is unchanged.",
  holdout:
    "Whether the sky holds its light out: drawn black, a hole punched in the image's alpha by its coverage, where the alpha holdout is in effect.",
}

/** What each field of the atmosphere's ozone layer means (`SceneOzoneLayer`). */
export const OZONE_LAYER_MEANINGS: Readonly<Record<keyof SceneOzoneLayer, string>> = {
  altitude: 'Height in kilometres of the densest air of the layer.',
  width: 'Distance in kilometres from the peak to where the layer ends.',
  peak: 'Density at the peak, a share of the absorption coefficient.',
}

/** The fields of a height fog published with their meanings: its own, and the two parts whose
 *  defaults it holds; the second layer, the cubemap, the volume and the screen-space scattering are
 *  objects of their own (`SceneHeightFog`). */
type PublishedFog = Exclude<
  keyof SceneHeightFog,
  'secondLayer' | 'cubemap' | 'volumetric' | 'screenSpaceScattering'
>

/** What each field of a scene's height fog means (`SceneHeightFog`,
 *  `../scene/core/fogHeight.ts`). */
export const HEIGHT_FOG_MEANINGS: Readonly<Record<PublishedFog, string>> = {
  color: 'The light the fog scatters by itself; black lets an atmosphere give the fog its colour.',
  baseDensity: 'Density of the fog at baseHeight, per metre, at least 0.',
  falloff:
    'How fast the density falls off with height, per metre, at least 0: it halves every 1 / falloff metres; 0 keeps it uniform.',
  baseHeight: 'Height in metres the density is baseDensity at.',
  maxOpacity: "Most of a surface's light the fog may hide, 0 to 1.",
  startDistance: 'Distance from the eye in metres where the fog starts.',
  cutoffDistance: 'Distance from the eye in metres past which there is no fog at all; 0, none.',
  directional: "The sun's lobe in the fog: its sharpness, where it starts and its colour.",
  skyContribution:
    "Factor of the atmosphere's sky radiance the fog takes on, per channel, at least 0.",
  horizontalLimit:
    "Horizontal distance from the eye in metres where a ray stops integrating the fog's light; 0, none.",
  inMainView: 'Whether the views the page draws show the fog.',
  inSkyCapture:
    "Whether the distant fog is laid over the sky of the sky light's real-time capture, and so lights the scene through it.",
  inReflectionCaptures:
    'Whether the scene the sky light captures from its own place shows the fog.',
  holdout:
    "Whether the fog holds its light out: drawn black, a hole punched in the image's alpha by its coverage, where the alpha holdout is in effect.",
  skyLightScattering: "The sky light's capture as a light of the fog: its strength and roughness.",
}

/** What each field of the fog's sun lobe means (`SceneFogDirectional`). */
export const FOG_DIRECTIONAL_MEANINGS: Readonly<Record<keyof SceneFogDirectional, string>> = {
  exponent: "The lobe's sharpness, above 0: the light scattered is max(0, ray · sun)^exponent.",
  startDistance: "Distance along the ray in metres before the sun's light is scattered.",
  color:
    "Luminance scattered toward the sun, times the sun's own; black scatters only the atmosphere's sun light.",
}

/** What each field of the fog's sky light scattering means (`SceneSkyLightScattering`). */
export const FOG_SKY_LIGHT_MEANINGS: Readonly<Record<keyof SceneSkyLightScattering, string>> = {
  strength:
    "How far the fog's in-scattering colour is the sky light's rather than its own, 0 to 1; the sun's lobe fades by it.",
  roughness: 'Roughness the cube is read at, 0 to 1: the blur that stands for the phase.',
}
