/**
 * The schema of a body's collision and of its shape (`PhysicsBodyOptions.collision`, `.shape`),
 * built from the engine's own tables — its channels, profiles and responses, the natures each
 * `enabled` name turns on (`COLLISION_ENABLED`) — and from the words of each kind of shape, one for
 * each kind `PhysicsShape` declares (`SHAPE_WORDS`, which fails to compile when one is missing), so
 * no list here can drift from the engine's.
 */
import {
  COLLISION_CHANNELS,
  COLLISION_ENABLED,
  COLLISION_PROFILES,
  defaultProfile,
  MOTION_PROFILES,
  RESPONSE,
} from '../physics/collisionChannels.ts'
import type { PhysicsShape } from '../physics/options.ts'
import type { JsonSchemaProperty } from './types.ts'

/** What each kind of collision shape is: every kind `PhysicsShape` declares, none other. */
const SHAPE_WORDS: Readonly<Record<PhysicsShape['type'], string>> = {
  box: 'a box of `halfExtents` [x, y, z]',
  sphere: 'a sphere of `radius`',
  capsule: 'a capsule of `halfHeight` and `radius`',
  cylinder: 'a cylinder of `halfHeight` and `radius`, tapering to `radiusBottom`',
  triangles: "the geometry's own triangles, a static or kinematic body's",
  hull: "the convex hull of the geometry's vertices",
  compound: 'primitives placed in the object’s frame (`parts`), one rigid body',
  heightField: 'a static height field of `sampleCount` × `sampleCount` `heights`, `quad` apart',
}

/** A word among `names`, `description` saying what it is. */
const word = (names: readonly string[], description: string): JsonSchemaProperty => ({
  type: 'string',
  enum: names,
  description,
})

/** The profile a body names none of starts from, by its motion (`defaultProfile`), in words. */
const motionWords = () =>
  [
    ...Object.entries(MOTION_PROFILES).map(([motion, profile]) => `${profile} ${motion}`),
    `${defaultProfile('static', true)} a sensor`,
  ].join(', ')

/** A body's collision (`CollisionOptions`): its profile, channel, responses and natures. */
export const collisionProperty = (): JsonSchemaProperty => ({
  type: 'object',
  description: `Which channels the body meets and how, over a profile: left out, the profile its motion names (${motionWords()}).`,
  properties: {
    profile: word(Object.keys(COLLISION_PROFILES), 'The profile it starts from.'),
    objectType: word(
      COLLISION_CHANNELS,
      "The channel it is, what the others answer to; left out, the profile's.",
    ),
    responses: {
      type: 'object',
      description: "What it answers to each channel named, over the profile's.",
      properties: Object.fromEntries(
        COLLISION_CHANNELS.map((channel) => [
          channel,
          word(Object.keys(RESPONSE), `What it answers to ${channel}.`),
        ]),
      ),
    },
    enabled: word(
      Object.keys(COLLISION_ENABLED),
      "Whether it takes part in the simulation, in the queries, in both or in neither; left out, the profile's.",
    ),
  },
})

/** A body's collision shape (`PhysicsShape`): its kind, the others' fields its kind's. */
export const shapeProperty = (): JsonSchemaProperty => ({
  type: 'object',
  description: `The collision shape, where the one inferred from the geometry is not wanted, sizes in the object's frame before its scale: ${Object.entries(
    SHAPE_WORDS,
  )
    .map(([kind, words]) => `${kind}, ${words}`)
    .join('; ')}.`,
  properties: { type: word(Object.keys(SHAPE_WORDS), 'Its kind.') },
  required: ['type'],
})
