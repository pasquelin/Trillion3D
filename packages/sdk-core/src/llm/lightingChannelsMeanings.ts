import { LIGHTING_CHANNEL_NAMES, type LightingChannels } from '../contracts/lightingChannelsAbi.ts'
import type { JsonSchemaProperty } from './types.ts'

/** What the light tool's `lightingChannels` field means (`SceneLight.lightingChannels`). */
const LIGHT_CHANNELS =
  'The lighting channels this light is in, an object { channel0, channel1, channel2 } of three booleans; channel 0 alone by default. The light lights the surfaces of an object, and its shadow holds the object as a caster, only when the object is in at least one of the same channels (Object3D.lightingChannels). They act on the direct light of opaque surfaces and of translucent surfaces lit in the forward pass; the translucency lighting volume, the fog and the indirect light do not read them.'

/**
 * A `lightingChannels` field (`../contracts/lightingChannelsAbi.ts`): three required booleans —
 * written whole, as both the light (`SceneLight.lightingChannels`) and the object
 * (`Object3D.lightingChannels`) refuse a set that names fewer —, each saying whether `who` is in
 * that channel, with its default where `defaults` gives them. The light tool's by default, its
 * meaning as the language-model tools and the site say it.
 */
export const lightingChannelsProperty = (
  who = 'the light',
  description = LIGHT_CHANNELS,
  defaults?: Readonly<LightingChannels>,
): JsonSchemaProperty => ({
  type: 'object',
  description,
  properties: Object.fromEntries(
    LIGHTING_CHANNEL_NAMES.map((name) => [
      name,
      {
        type: 'boolean',
        ...(defaults && { default: defaults[name] }),
        description: `Whether ${who} is in ${name.replace('channel', 'channel ')}.`,
      } satisfies JsonSchemaProperty,
    ]),
  ),
  required: LIGHTING_CHANNEL_NAMES,
})
