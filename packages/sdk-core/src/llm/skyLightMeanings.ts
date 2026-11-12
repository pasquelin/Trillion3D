import type { SKY_LIGHT_RULES } from '../modules/sky/skyLight.ts'

/** What each setting of the sky module's sky light means (`../modules/sky/skyLight.ts`): the light
 *  that captures the sky into a cube for the reflections and the diffuse light, with the defaults
 *  of a new level's sky light. */
export const SKY_LIGHT_MEANINGS: Readonly<Record<keyof typeof SKY_LIGHT_RULES, string>> = {
  realTimeCapture:
    "Whether the sky is captured every time it changes (the real-time capture), where the light is movable or stationary; on for a level's sky light, off for the component.",
  mobility:
    "How the light may change: 'movable' (a level's sky light), 'stationary' (the component's) or 'static'.",
  intensity: "Factor on the light's colour: the light given is their product.",
  color: 'Colour of the light, times its intensity.',
  volumetricScatteringIntensity:
    'How much of the sky light the volumetric fog scatters; read by the fog, not by the capture.',
  cubemapResolution:
    "Side in texels of the light's cube, made a power of two between 8 and the device's limits.",
  lowerHemisphereIsSolidColor:
    "Whether every direction below the horizon is lowerHemisphereColor, by lowerHemisphereCoverage; off for a level's sky light (the sky's own), on for the component.",
  lowerHemisphereColor: 'Colour of the directions below the horizon, where that switch is on.',
  lowerHemisphereCoverage:
    'Share of the directions below the horizon the colour covers, 0 to 1: the sky and the clouds show through the rest.',
  sourceType:
    "What a light that is no real-time capture lights with: 'capturedScene', the scene drawn from the light's place, or 'specifiedCubemap', a picture.",
  sourceCubemapAngle:
    'Turn in degrees of a specified cubemap about the vertical; read only where the source is one.',
  skyDistanceThreshold:
    'Near plane, in centimetres, of the faces of a captured scene: what is nearer is not captured.',
  captureEmissiveOnly: 'Whether a captured scene keeps only the light its surfaces emit.',
  occlusionMaxDistance:
    'Distance the distance-field occlusion of the sky light looks for occluders over.',
  contrast: 'Contrast of the distance-field occlusion, from 0.',
  occlusionExponent:
    'Exponent on the distance-field occlusion: above 1 darkens the occluded parts more.',
  minOcclusion:
    'Least light the distance-field occlusion leaves, used from 0 to 1 (a value outside is clamped to it).',
  occlusionTint: 'Colour the occluded parts of the sky light take.',
  occlusionCombineMode:
    "How the distance-field occlusion meets the material's own: 'minimum' keeps the darker, 'multiply' multiplies them.",
  cloudAmbientOcclusion:
    "Whether the clouds occlude the sky within the air: a map, seen from above, that fades the multiple scattering of the air's first light out under the clouds. The capture, the cube and its harmonics do not read it.",
  cloudAmbientOcclusionStrength: 'How much light the clouds’ occlusion map blocks, at least 0.',
  cloudAmbientOcclusionExtentKm:
    'Radius in kilometres round the camera the clouds’ occlusion map covers, from 1.',
  cloudAmbientOcclusionMapResolutionScale:
    "Factor on the clouds' occlusion map's 512 texels a side, from 0.25.",
  cloudAmbientOcclusionApertureScale:
    'Cone, from the vertical, the occlusion map’s hemisphere filter takes in, 0 to 1: 0 one direction, sharp; 1 the whole hemisphere, blurry.',
  affectsWorld: 'Whether the light lights the scene at all.',
  castShadows: 'Whether the sky light is shadowed by the distance-field occlusion.',
  castVolumetricShadow: 'Whether the sky light is shadowed in the volumetric fog.',
  castRayTracedShadow:
    "Whether the light is lit by traced rays: 'useProjectSetting' as the project's rayTracedSkyLight says, else 'enabled' or 'disabled'.",
  samplesPerPixel: 'Rays a pixel casts for the ray-traced sky light, never fewer than 2.',
  transmission:
    "Whether the light's diffuse light goes through the surfaces that let it, where it is movable and casts shadows.",
}
