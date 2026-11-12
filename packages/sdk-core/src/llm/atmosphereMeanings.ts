import type { SceneAtmosphere, SceneOzoneLayer } from '../scene/core/atmosphere.ts'
import type {
  SceneFogDirectional,
  SceneHeightFog,
  SceneSkyLightScattering,
} from '../scene/core/fogHeight.ts'
import type { SECOND_LAYER_RULES } from '../scene/core/fogSecond.ts'
import type { FOG_CUBEMAP_RULES } from '../scene/core/fogCubemap.ts'
import type { VOLUMETRIC_FOG_RULES } from '../scene/core/fogVolumetric.ts'
import type { FOG_SCREEN_SPACE_RULES } from '../scene/core/fogScreenSpace.ts'

/** What each field of a scene's atmosphere means (`SceneAtmosphere`,
 *  `../scene/core/atmosphere.ts`). */
export const ATMOSPHERE_MEANINGS: Readonly<Record<keyof SceneAtmosphere, string>> = {
  planetRadius: 'Radius of the planet in kilometres.',
  height: 'Thickness of the air above the ground in kilometres.',
  groundHeight: "Height in scene metres of the planet's ground: its top meets the scene there.",
  groundPosition:
    "Where on the ground plane the planet's top stands, [x, z] in scene metres, the sphere's centre under it: [0, 0], the default, puts the top at the world's origin; with groundHeight it places the planet whole, its top at (x, groundHeight, z), and a planet whose centre is to stand at a place is given that place with a groundHeight its radius over it.",
  groundAlbedo:
    "The planet's ground colour below the horizon, linear: the share of light it bounces.",
  rayleighScattering: 'Rayleigh scattering at the ground, per kilometre and per colour channel.',
  rayleighScaleHeight: 'Height in kilometres over which the Rayleigh density falls by a factor e.',
  mieScattering: 'Mie scattering at the ground, per kilometre and per colour channel.',
  mieAbsorption: 'Mie absorption at the ground, per kilometre and per colour channel.',
  mieAnisotropy:
    'How much the haze keeps the light forward, from -0.999 to 0.999: 0 spreads it evenly, a negative value keeps it backward.',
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
    'Scale of the samples the air is marched with, from 0.25: below 1 cheaper and coarser, above 1 finer, up to the caps the quality settings give the marches (atmosphereSamplesMax, skyTableSamplesMax, aerialSamplesPerSlice).',
  inMainView:
    "Whether the sky, the sun's disk and the haze are drawn in the view the camera sees; off, the air draws nothing there — the sky is black, the fog alone over it, and the surfaces and the clouds are not hazed — while the light the air gives (the sun's, tinted by it) and what the sky light captures of it are unchanged.",
  holdout:
    "Whether the sky holds its light out: drawn black, a hole punched in the image's alpha by its coverage, and the haze on the surfaces and the clouds adding no light, where the alpha holdout is in effect (primitiveAlphaHoldout, propagateAlpha).",
}

/** What each field of the atmosphere's ozone layer means (`SceneOzoneLayer`). */
export const OZONE_LAYER_MEANINGS: Readonly<Record<keyof SceneOzoneLayer, string>> = {
  altitude: 'Height in kilometres of the densest air of the layer.',
  width: 'Distance in kilometres from the peak to where the layer ends.',
  peak: 'Density at the peak, a share of the absorption coefficient.',
}

/** What each field of a scene's height fog means (`SceneHeightFog`,
 *  `../scene/core/fogHeight.ts`), its six parts each an object of its own. */
export const HEIGHT_FOG_MEANINGS: Readonly<Record<keyof SceneHeightFog, string>> = {
  color:
    'The light the fog scatters by itself, linear RGB; black lets an atmosphere give the fog its colour.',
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
  secondLayer:
    "A second layer of fog added to the first along the same rays: its own density, falloff and height, the first layer's colour, opacity, distances and lobe; a density of 0, the default, is none.",
  horizontalLimit:
    "Horizontal distance from the eye in metres where a ray stops integrating the fog's light and transmittance; 0, none.",
  cubemap:
    "The settings of a cubemap the fog's colour is read from by direction, a picture of the sky round the scene that the host gives (size and texels, no setting): with one, the fog's color and the sun's lobe are not read, the tinted cubemap gives the colour.",
  volumetric:
    'The volume that scatters the lights through the fog, in beams where a shadow cuts a light: off by default; an object, {} for every default, turns it on with the fields it names.',
  screenSpaceScattering:
    'The fog and part of the lit image blurred in the plane of the screen, for the light the fog scatters many times: off by default; an object, {} for every default, turns it on with the fields it names.',
  inMainView: 'Whether the views the page draws show the fog.',
  inSkyCapture:
    "Whether the distant fog is laid over the sky of the sky light's real-time capture, and so lights the scene through it.",
  inReflectionCaptures:
    'Whether the scene the sky light captures from its own place (the source capturedScene) shows the fog.',
  holdout:
    "Whether the fog holds its light out: drawn black, a hole punched in the image's alpha by its coverage, where the alpha holdout is in effect (primitiveAlphaHoldout, propagateAlpha).",
  skyLightScattering: "The sky light's capture as a light of the fog: its strength and roughness.",
}

/** What each field of the fog's sun lobe means (`SceneFogDirectional`). */
export const FOG_DIRECTIONAL_MEANINGS: Readonly<Record<keyof SceneFogDirectional, string>> = {
  exponent: "The lobe's sharpness, above 0: the light scattered is max(0, ray · sun)^exponent.",
  startDistance: "Distance along the ray in metres before the sun's light is scattered.",
  color:
    "Luminance scattered toward the sun, linear RGB, times the sun's own; black scatters only the atmosphere's sun light.",
}

/** What each field of the fog's sky light scattering means (`SceneSkyLightScattering`). */
export const FOG_SKY_LIGHT_MEANINGS: Readonly<Record<keyof SceneSkyLightScattering, string>> = {
  strength:
    "How far the fog's in-scattering colour is the sky light's rather than its own, from 0, none: 1 is the sky light's alone and the sun's lobe fades by it to nothing; above 1 the mix carries on past the sky light's colour and the lobe turns dark, as the reference's does.",
  roughness:
    'Roughness the cube is read at, 0 to 1: the blur of the read, which stands for the dispersion a phase function gives.',
}

/** What each setting of the fog's second layer means (`SceneSecondLayer`,
 *  `../scene/core/fogSecond.ts`). */
export const FOG_SECOND_LAYER_MEANINGS: Readonly<Record<keyof typeof SECOND_LAYER_RULES, string>> =
  {
    baseDensity:
      'Density of the second layer at its base, per metre, held to 0 to 1 at every run: a value past 1 reads as 1; 0, the default, is no second layer.',
    falloff:
      'How fast the second layer thins out with height, per metre, held to 0 to 0.2 at every run: it halves every 1 / falloff metres.',
    heightShift:
      "Where the second layer's base lies above the first layer's baseHeight, in metres, negative below.",
  }

/** What each setting of the fog's cubemap means (`SceneFogCubemap`, `../scene/core/fogCubemap.ts`);
 *  its picture is data, no setting. */
export const FOG_CUBEMAP_MEANINGS: Readonly<Record<keyof typeof FOG_CUBEMAP_RULES, string>> = {
  tint: 'Factor the colour read from the cubemap is multiplied by, per channel, at least 0: white leaves it as it is.',
  turn: 'Rotation of the cubemap about the vertical, in degrees, from 0 to 360.',
  sharpFrom:
    'Distance from the eye in metres from which a ray reads the cubemap at its sharpest; nearer, it blends toward the average colour.',
  averageUntil:
    "Distance from the eye in metres up to which a ray reads only the average colour of the cubemap's faces around its direction.",
}

/** What each setting of the fog's volume means (`SceneVolumetricFog`,
 *  `../scene/core/fogVolumetric.ts`). */
export const VOLUMETRIC_FOG_MEANINGS: Readonly<Record<keyof typeof VOLUMETRIC_FOG_RULES, string>> =
  {
    anisotropy:
      'How the light scatters in the volume, held to -0.99 to 0.99 at every run: 0 equally in every direction, toward 1 onward where the light goes, toward -1 back to its source; beams seen from the side need a value near 0, and the reference keeps it within ±0.9.',
    particleColor:
      "Share of each channel of the light a particle scatters, 0 to 1: water's is white, dust's darker.",
    glow: "Light the fog emits per channel, at least 0, for each metre a ray crosses, so the longer a ray crosses the fog the more it adds: 1 is a hundredth per metre (the reference's number per centimetre, divided by 10 000); where fogMatchesVolume is on, it is read in the reference's other unit and follows the medium's density, its number times the density per centimetre, as the fog's own colour scatters.",
    densityScale:
      'Factor on the extinction the volume reads from the height fog, at least 0: above 1 the particles absorb more.',
    reach:
      'Distance in metres the volume covers along the view past startAt, at least 0: longer reaches show the coarseness of its grid.',
    startAt: 'Distance from the eye in metres where the volume starts.',
    fadeInLength:
      'Distance in metres over which the volume fades in from its start; 0 fades nothing.',
    useFogColors:
      "Whether the fog's own colours scatter the lights, its color for the sky light and its directional.color for the sun, so the volume matches the fog in the distance at the price of light the surfaces do not give.",
    staticLightingScatteringIntensity:
      'Share of the baked indirect light (the volumetric lightmap, volumetricLightmap) the volume scatters, at least 0: the indirect light of the stationary lights and the direct and indirect light of the static ones, which no dynamic light gives it.',
  }

/** What each setting of the fog's screen-space scattering means (`SceneFogScreenSpaceScattering`,
 *  `../scene/core/fogScreenSpace.ts`). */
export const FOG_SCREEN_SPACE_MEANINGS: Readonly<
  Record<keyof typeof FOG_SCREEN_SPACE_RULES, string>
> = {
  sceneColorScatteringAmountScale:
    "Share of the lit image injected into the blur, at least 0: 0 scatters the fog's light alone, 1 the fog's and the image's, above 1 more of the image where the fog is thin, never more than the image holds.",
  sceneColorScatteringAmountPower:
    'Power on the amount of the image scattered once the scale has set it, at least 0: below 1 scatters more where the fog is thin.',
  spreadScale:
    'Scale of the spread, at least 0: the level of the blurred texture a pixel reads; higher makes the scene and the thick fog fuzzier, too high leaves halos at depth edges.',
  blurControl:
    'How much of the blurrier levels is injected back into the sharper ones as the blurred texture is built, 0 to 1: 1 makes the scattering one average colour.',
}
