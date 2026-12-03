import { LIGHT_SETTINGS } from '../scene/light/contracts.ts'
import { DEFAULT_INNER_CONE_ANGLE } from '../scene/light/fields.ts'
import { DEFAULT_LIGHT_UNITS, LIGHT_UNITS } from '../scene/light/lightUnits.ts'
import {
  BARN_DOOR_DEFAULT_LENGTH,
  BARN_DOOR_FLAT_ANGLE,
  BARN_DOOR_MAX_ANGLE,
} from '../scene/light/lightBarnDoor.ts'
import { lightContactShadowProperties } from './lightContactShadowSchema.ts'
import { lightShadowProperties } from './lightShadowSchema.ts'
import type { JsonSchemaProperty } from './types.ts'

/** The light tool's parameters of a spot's cone and of how a lamp falls off and how much of its
 *  light it gives (`SceneLight`, `../scene/light/contracts.ts`), each with the default the light
 *  takes when it names none. */
function lampProperties(): Record<string, JsonSchemaProperty> {
  return {
    intensityUnits: {
      type: 'string',
      enum: [...LIGHT_UNITS],
      default: DEFAULT_LIGHT_UNITS,
      description:
        "Point and spot only: the unit the intensity is written in; unitless by default. candelas, a luminous intensity; lumens, a flux spread over the point's sphere or the spot's cone; nits, a luminance times the area of the source's sphere or capsule (none without an emitterRadius); ev, an exposure value at ISO 100, 2 to that power candelas; unitless, 16 candelas for every 10 000.",
    },
    innerConeAngle: {
      type: 'number',
      minimum: 0,
      maximum: 1.57,
      default: DEFAULT_INNER_CONE_ANGLE,
      description:
        'Spot only: the half-angle in radians of the cone inside which the light is whole; it fades to nothing at the outer cone, by the square of a ramp in the cosine between the two. 0, the default, fades across the whole cone; an inner cone as wide as the outer one fades only across a milliradian at its edge.',
    },
    inverseSquared: {
      type: 'boolean',
      default: true,
      description:
        'Point and spot only: whether the light falls off as the inverse square of the distance, windowed to nothing at its range; false falls off by the range alone, as radialExponent says, with no distance weight.',
    },
    radialExponent: {
      type: 'number',
      exclusiveMinimum: 0,
      default: LIGHT_SETTINGS.radialExponent,
      description:
        'Point and spot only, where inverseSquared is false: the exponent the light is one less the squared share of its range to; greater is a tighter pool.',
    },
    diffuseShare: {
      type: 'number',
      minimum: 0,
      maximum: 1,
      default: 1,
      description:
        "The share of this light's diffuse light the surfaces take, and of its transmission through a thin surface and of the light it gives the bounce; 0 gives them none.",
    },
    specularShare: {
      type: 'number',
      minimum: 0,
      maximum: 1,
      default: 1,
      description:
        "The share of this light's specular light the surfaces take; 0 leaves the highlight out.",
    },
    inverseExposureBlend: {
      type: 'number',
      minimum: 0,
      maximum: 1,
      default: 0,
      description:
        "Point, spot and rect only: how much the light's strength is divided by the image's exposure. 0 keeps the strength whatever the exposure; 1 divides it by the exposure, so the light looks the same in a dark scene and a bright one; between, the geometric blend.",
    },
    maxDrawDistance: {
      type: 'number',
      minimum: 0,
      default: 0,
      description:
        'Point, spot and rect only: the distance from the view, in metres, past which the light is left out of the image, its lighting and its shadow, in a perspective view. 0 sets no limit; a light is also left out where it spans less than a small share of the screen (lightMinScreenRadius).',
    },
    maxDistanceFadeRange: {
      type: 'number',
      minimum: 0,
      default: 0,
      description:
        'Point, spot and rect only, beside a maxDrawDistance: the distance in metres before it over which the light and its shadow fade out as the view nears it, from whole to nothing; 0 cuts the light whole at its draw distance.',
    },
    ...sourceProperties(),
  }
}

/** The light tool's parameters of a rect's barn doors and picture, of a lamp's profile and of a classic shadow's sharpening. */
function sourceProperties(): Record<string, JsonSchemaProperty> {
  return {
    barnDoorAngle: {
      type: 'number',
      minimum: 0,
      maximum: BARN_DOOR_MAX_ANGLE,
      default: BARN_DOOR_FLAT_ANGLE,
      description:
        "Rect only: the angle in degrees between each of its four barn doors and the face's normal; the doors shade the face from the points they stand between it and, 0 narrowing the beam the most. From 88 up they lie flat and shade nothing.",
    },
    barnDoorLength: {
      type: 'number',
      minimum: 0,
      default: BARN_DOOR_DEFAULT_LENGTH,
      description: 'Rect only: the length of each barn door in metres; 0 shades nothing.',
    },
    shadowSharpen: {
      type: 'number',
      minimum: 0,
      maximum: 1,
      default: 0,
      description:
        "How much the filter of this light's classic shadow (shadowVirtualEnable off) is sharpened, from 0 to 1: its penumbra narrowed about its middle, eight times at 1.",
    },
    sourceTexture: {
      type: 'string',
      description:
        "Rect only: the id of a picture the page registered (setRectLightTexture) that the rectangle's light is multiplied by, a window or a screen; none by default.",
    },
    iesProfile: {
      type: 'string',
      description:
        'Point and spot only: the id of a light profile the compiler wrote from an IES file, which shapes the light by direction, read along its direction and round its emitterAxis (both needed); none by default.',
    },
    useIesBrightness: {
      type: 'boolean',
      default: false,
      description:
        "Beside an iesProfile: whether the light's intensity is its profile's brightness (iesBrightness) times iesBrightnessScale, in place of intensity.",
    },
    iesBrightnessScale: {
      type: 'number',
      minimum: 0,
      default: 1,
      description:
        "Beside an iesProfile and useIesBrightness: the factor on the profile's brightness.",
    },
  }
}

/** The light tool's parameters that are not its basics, the sun's shadow settings, the contact
 *  shadows' and the lamps'. */
export const lightProperties = () => ({
  ...lampProperties(),
  ...lightShadowProperties(),
  ...lightContactShadowProperties(),
})
