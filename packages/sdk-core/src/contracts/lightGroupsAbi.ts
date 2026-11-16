/**
 * THE LIGHT GROUPS, written once and read by every carrier of them: an object and a light each
 * hold three channels, and a light lights an object's surface only where they share one (an object and
 * a light with the default share the first, so the default lights as it always did). They act on the
 * direct lighting of the opaque surfaces, of the translucent surfaces lit in the forward pass, and on
 * the shadows the lights cast (a caster in no channel of the light casts none of its own into that
 * light's maps); the translucent light volume, the fog and the indirect lighting do not read them.
 *
 * - the public form is `{ channel0, channel1, channel2 }`, each true or false (`LightGroups`),
 *   channel 0 alone by default (`DEFAULT_LIGHT_GROUPS`); a mask with no channel at all is legal and
 *   lights nothing, or is lit by nothing;
 * - the engine's form is the three bits of a mask, channel `n` the bit `n` (`lightGroupMask`);
 * - the carriers hold the mask stored (`storedLightGroups`): its first bit turned over, so that a
 *   word never written (all zero) says the default, as the pixel's, the light's and the object's do.
 *
 * Every shift, in whatever word a carrier holds the three bits, is that carrier's own, next to the
 * bits beside them; no carrier restates a count or a mask.
 */

import { isSwitchSet } from './nameMatch.ts'

/** An object's or a light's light groups: each true where the object or light is in the
 *  channel — each declared with its meaning, which the LLM kit publishes
 *  (`OBJECT_DEFAULTS_SCHEMA.fields`), the names the list's (`LIGHT_GROUP_NAMES`). A type, not
 *  an interface: a record of the names (`BY_MASK`) is one. */
export type LightGroups = {
  /** Whether it is in channel 0, where every object and light is by default. */
  readonly channel0: boolean
  /** Whether it is in channel 1. */
  readonly channel1: boolean
  /** Whether it is in channel 2. */
  readonly channel2: boolean
}

/** The names of the channels, in the order of the bits of their mask: each one the type declares,
 *  and every one, which the LLM kit's test holds to the declaration (`object-fields.test.ts`). */
export const LIGHT_GROUP_NAMES = [
  'channel0',
  'channel1',
  'channel2',
] as const satisfies readonly (keyof LightGroups)[]
/** The channels a light and an object each hold. */
// A literal, held to the names' count by its type: a count read off the list is a property read a bundle that reads no channel cannot drop.
export const LIGHT_GROUP_COUNT: (typeof LIGHT_GROUP_NAMES)['length'] = 3

/** The mask of every channel: the bits of the channels a word holds. */
// A literal, held to the count by its test: in a module that imports, a bundle keeps an operation on
// a binding — a shift of the count — as one that may run code (`tests/integration/sdk-bundle.test.ts`).
export const ALL_LIGHT_GROUPS_MASK = 0b111
/** The mask of the default: channel 0 alone. */
export const DEFAULT_LIGHT_GROUPS_MASK = 1

/** The channels of each mask, one frozen object a mask: what a getter hands out, so that no reader
 *  edits the channels of the object by writing into what it read. Built inside the call marked
 *  pure, its length a sum a bundle that reads no channel would otherwise keep. */
const BY_MASK: readonly Readonly<LightGroups>[] = /* @__PURE__ */ (() =>
  Array.from(
    { length: ALL_LIGHT_GROUPS_MASK + 1 },
    (_, mask) =>
      Object.freeze(
        Object.fromEntries(
          LIGHT_GROUP_NAMES.map((name, bit) => [name, (mask & (1 << bit)) !== 0]),
        ),
      ) as LightGroups,
  ))()

/** The default channels: channel 0 alone. */
export const DEFAULT_LIGHT_GROUPS: Readonly<LightGroups> = /* @__PURE__ */ (() =>
  BY_MASK[DEFAULT_LIGHT_GROUPS_MASK]!)()

/** The mask of `channels`: channel `n` is bit `n`. */
export const lightGroupMask = (channels: LightGroups) =>
  LIGHT_GROUP_NAMES.reduce((mask, name, bit) => mask | (channels[name] ? 1 << bit : 0), 0)

/** The channels of `mask`, the one frozen object that says them. */
const lightGroupsOfMask = (mask: number) => BY_MASK[mask & ALL_LIGHT_GROUPS_MASK]!

/** The mask stored (and the stored mask, the same operation back): the default's bit turned over, so
 *  that zero is the default. */
export const storedLightGroups = (mask: number) => mask ^ DEFAULT_LIGHT_GROUPS_MASK

/** The stored mask of `channels`: what a carrier of an object's channels holds. */
export const storedChannelsOf = (channels: LightGroups) =>
  storedLightGroups(lightGroupMask(channels))

/** Whether `value` is a channel set: an object with the three names, each true or false, and no
 *  other (`isSwitchSet`, what a write by name checks too). */
export const isLightGroups = (value: unknown): value is LightGroups =>
  isSwitchSet(LIGHT_GROUP_NAMES, value)

/** What a set of light groups is, for the refusal of one that is not. */
export const LIGHT_GROUPS_EXPECTED = '{ channel0, channel1, channel2 }, each true or false'

/** Why `value` is no set of light groups, or `undefined`. */
export const lightGroupsRefusal = (property: string, value: unknown) =>
  isLightGroups(value) ? undefined : `${property} is ${LIGHT_GROUPS_EXPECTED}`

/** `channels` as the one frozen set that says it: what a carrier of the channels holds, so that equal sets
 *  are the same value. */
export const internLightGroups = (channels: LightGroups) =>
  lightGroupsOfMask(lightGroupMask(channels))
