import type { CLOUD_RULES } from '../modules/sky/clouds.ts'

/** What each setting of the sky module's cloud layer means (`../modules/sky/clouds.ts`): a shell
 *  round the planet ray marched from the eye. Distances are in kilometres. */
export const CLOUD_MEANINGS: Readonly<Record<keyof typeof CLOUD_RULES, string>> = {
  baseAltitudeKm: 'Altitude in kilometres of the bottom of the layer above the ground.',
  thicknessKm: 'Thickness of the layer in kilometres, from 0.1.',
  farthestEntryKm:
    'Distance in kilometres past which a ray entering the layer is not traced, from 1.',
  nearestStartKm:
    'Nearest distance in kilometres a ray starts at, at least 0; a pixel nearer takes no cloud.',
  marchLengthFrom:
    "Where the longest path traced is measured from: 'layerEntry', where the ray enters the layer, or 'eye'.",
  marchLengthKm: 'Longest path in kilometres a ray is traced over, from 0.1.',
  planetRadiusKm:
    'Radius of the planet in kilometres, 0.1 to 10000; read only where no atmosphere gives one.',
  groundAlbedo: "Colour of the ground's light the clouds bounce.",
  sunTintPerSample:
    "Whether the sun's colour through the air is taken at each sample of a ray, not once per ray.",
  undersideSkyLoss:
    "How much sky light the cloud's underside loses, 0 to 1, where the material gives no occlusion of its own.",
  viewSamplesScale:
    'Factor on the samples a view ray takes (96 at 1, at most the quality cap), from 0.05.',
  reflectionSamplesScale: 'Factor on the samples of a ray in a reflection, from 0.05.',
  shadowSamplesScale: 'Factor on the samples of a shadow ray (10 at 1, at most 24), from 0.05.',
  reflectionShadowSamplesScale: 'Factor on the samples of a shadow ray in a reflection, from 0.05.',
  shadowRayLengthKm: 'How far in kilometres a shadow ray goes toward a light, from 0.01.',
  opaqueBelow:
    'Transmittance, 0 to 1, under which a ray ends: what lies behind is taken as hidden.',
  hazeRayleighStartKm:
    "Distance in kilometres where the air's Rayleigh scattering starts to tint the cloud.",
  hazeRayleighFadeKm: 'Distance in kilometres over which that tint comes in.',
  hazeMieStartKm: "Distance in kilometres where the air's Mie scattering starts to tint the cloud.",
  hazeMieFadeKm: 'Distance in kilometres over which that tint comes in.',
  alphaHole:
    "Whether the clouds hold their light out: drawn black, their coverage laid on the image's alpha, where the alpha holdout is in effect.",
  inMainView: 'Whether the clouds are drawn in the view the camera sees.',
  inSkyCapture: "Whether the clouds are drawn in the sky light's capture.",
}
