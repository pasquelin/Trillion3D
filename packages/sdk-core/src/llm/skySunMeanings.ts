import type { SUN_LIGHT_RULES } from '../modules/sky/sunPart.ts'
import type { CLOUD_SHADOW_LIGHT_RULES } from '../modules/sky/cloudShadow.ts'

/** What each setting of the sky module's sun means (`../modules/sky/sunPart.ts`): its light, the
 *  one directional light of the air, with the defaults of a new level's sun. */
export const SUN_LIGHT_MEANINGS: Readonly<Record<keyof typeof SUN_LIGHT_RULES, string>> = {
  intensity: 'Illuminance of the sun in lux, at least 0.',
  color: "Colour the sun's illuminance is multiplied by.",
  useTemperature:
    "Whether the sun's colour is also multiplied by the colour of a black body at temperatureKelvin; on for a level's sun, off for the directional light component.",
  temperatureKelvin:
    'Temperature in kelvin of the black body useTemperature takes the colour of, used between 1000 and 15000 (a value outside is clamped to it); 6500 is white.',
  angle:
    "Apparent diameter of the sun's disk in degrees, 0 to 180: it sizes the soft shadow and the disk drawn in the sky.",
  rotation:
    "Pitch, yaw and roll of the sun in degrees: a negative pitch shines down, the yaw turns it about the vertical, and the roll, about the light's own axis, changes nothing.",
  shadowDistance:
    "Distance in metres the sun's classic shadow cascades reach (shadowVirtualEnable off), times the view's shadowDistanceScale; 0 draws none. A level's sun reaches 200, the directional light component 400.",
  castShadow: 'Whether the sun casts shadows.',
  distanceFieldShadows:
    "Whether the sun's distance-field cascade follows its near shadows, where the scene's meshes have distance fields; off for a level's sun, on for the component.",
  distanceFieldShadowDistance:
    'Distance in metres the distance-field cascade ends at; a level sets 300, the component 512.',
  shadowsAir:
    "Whether the sun's shadow also shades the air: the haze and the sky's march read it along their rays; on for a level's sun, off for the component.",
  shadowsFog: "Whether the sun's shadow also shades the volumetric fog.",
  fogScattering:
    'How much of the sun the volumetric fog and the clouds scatter, at least 0: 0 leaves it out of both.',
  atmosphereSunIndex:
    "Which of the air's two lights the sun is: 0 the first, 1 the second (a moon, or a second sun).",
  forwardShadingPriority:
    "The sun's priority for the one directional light the forward readers take (the translucent surfaces' cloud shade, the volumetric fog), a whole number of at least 0: the highest is chosen, equals going to the brightest.",
  transmittancePerPixel:
    "Whether the air's transmittance toward the sun is read for each surface point, not once at the ground.",
  sunDiskTint: "Colour the sun's disk in the sky is multiplied by; never the light the sun gives.",
}

/** What each cloud shadow setting of a light means (`../modules/sky/cloudShadow.ts`), as the sky
 *  module's sun holds them. */
export const CLOUD_SHADOW_LIGHT_MEANINGS: Readonly<
  Record<keyof typeof CLOUD_SHADOW_LIGHT_RULES, string>
> = {
  shadowsClouds:
    "Whether the cloud march reads the light's opaque shadow map where it samples the clouds' light; a level's sun turns it on.",
  castCloudShadows:
    'Whether the light has a cloud shadow map: a map seen along the light of where the cloud begins and how much light it lets through, read by the surfaces, the air and the fog.',
  cloudShadowStrength:
    "Weight of the light's cloud shadow map, at least 0: its extinction and optical depth are multiplied by it; 0 makes no map.",
  cloudShadowOnAtmosphereStrength:
    'How much of the cloud shadow the air takes, at least 0; read by the air, not by the map.',
  cloudShadowOnSurfaceStrength:
    'How much of the cloud shadow the surfaces take, at least 0; read by the surfaces, not by the map.',
  cloudShadowDepthBiasKm:
    'Kilometres added to the depth where the cloud begins in the shadow map: a positive bias moves the shadow away from the light.',
  cloudShadowExtentKm: 'Radius in kilometres round the camera the cloud shadow map covers, from 1.',
  cloudShadowResolutionScale:
    "Factor on the map's 512 texels a side, from 0.25: more is a sharper shadow for more memory.",
  cloudShadowRaySamplesScale:
    'Factor on the 16 samples a ray of the map takes through the cloud, from 0.25.',
  cloudScatteredLuminanceScale:
    'Linear factor per channel on the light inside the clouds, a scale and not a colour; read by the cloud march, not by the map.',
}
