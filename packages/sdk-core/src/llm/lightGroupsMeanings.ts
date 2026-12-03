import { LIGHT_GROUP_NAMES } from '../contracts/lightGroupsAbi.ts'
import type { JsonSchemaProperty } from './types.ts'

/** What the light tool's `lightGroups` field means (`SceneLight.lightGroups`). */
const LIGHT_CHANNELS =
  'The light groups this light is in, an object { channel0, channel1, channel2 } of three booleans; channel 0 alone by default. The light lights the surfaces of an object, and its shadow holds the object as a caster, only when the object is in at least one of the same channels (Object3D.lightGroups). They act on the direct light of opaque surfaces and of translucent surfaces lit in the forward pass; the translucent light volume, the fog and the indirect light do not read them.'

/**
 * The light tool's `lightGroups` field (`../contracts/lightGroupsAbi.ts`): three required
 * booleans — written whole, as the light (`SceneLight.lightGroups`) refuses a set that names
 * fewer —, each saying whether the light is in that channel, its meaning as the language-model
 * tools and the site say it.
 */
export const lightGroupsProperty = (): JsonSchemaProperty => ({
  type: 'object',
  description: LIGHT_CHANNELS,
  properties: Object.fromEntries(
    LIGHT_GROUP_NAMES.map((name) => [
      name,
      {
        type: 'boolean',
        description: `Whether the light is in ${name.replace('channel', 'channel ')}.`,
      } satisfies JsonSchemaProperty,
    ]),
  ),
  required: LIGHT_GROUP_NAMES,
  additionalProperties: false,
})
