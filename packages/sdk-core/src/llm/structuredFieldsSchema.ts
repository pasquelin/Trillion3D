import { ANGULAR_DAMPING, LINEAR_DAMPING } from '../physics/layout.ts'
import {
  DEFAULT_LIGHTING_CHANNELS,
  LIGHTING_CHANNEL_NAMES,
} from '../contracts/lightingChannelsAbi.ts'
import { CUSTOM_DEPTH_STENCIL_WRITE_MASKS } from '../contracts/customDepthAbi.ts'
import { flag, num } from './schemaParts.ts'
import type { JsonSchemaProperty } from './types.ts'

/** Three numbers, `what` each, `description` saying what they mean and their default. */
const triple = (description: string, what: string, above?: number): JsonSchemaProperty => ({
  type: 'array',
  items: above === undefined ? num(what) : { ...num(what), exclusiveMinimum: above },
  minItems: 3,
  maxItems: 3,
  description,
})

/** A body's structured options (`PhysicsBodyOptions`): its damping, its centre of mass, its inertia. */
const bodyFields = (): Record<
  'damping' | 'centerOfMassOffset' | 'inertiaScale',
  JsonSchemaProperty
> => ({
  damping: {
    type: 'object',
    description:
      'How much of its speed the body loses by itself, per second, as air and rolling do (dv/dt = −c·v), linear and angular apart. Set when the body is made.',
    properties: {
      linear: {
        ...num('Share of its speed lost per second, 0 and up.', 0),
        default: LINEAR_DAMPING,
      },
      angular: {
        ...num('Share of its spin lost per second, 0 and up.', 0),
        default: ANGULAR_DAMPING,
      },
    },
  },
  centerOfMassOffset: triple(
    "A dynamic body's centre of mass moved off its shape's, [x, y, z] metres in the object's own frame before its scale; it turns about it, its inertia taken there (the parallel-axis theorem). Set when the body is made. Default [0, 0, 0].",
    'One axis, metres.',
  ),
  inertiaScale: triple(
    "A dynamic body's inertia as if its shape were stretched by [x, y, z] along the object's axes at the same mass: above 1 it turns harder about the other two axes. Set when the body is made. Default [1, 1, 1].",
    'One axis, above 0.',
    0,
  ),
})

/** One shape of an object's shadow body (`ShadowCapsuleBody`). */
const shadowShape = (): JsonSchemaProperty => ({
  type: 'object',
  description:
    'A sphere, or a capsule along its z axis turned by `rotation`, in the space of a bone, metres.',
  properties: {
    bone: { type: 'string', description: 'The bone it is fitted to.' },
    kind: { type: 'string', enum: ['sphere', 'capsule'], description: 'Its shape.' },
    center: triple('Its centre in the bone’s space, metres.', 'One axis, metres.'),
    radius: { ...num('Its radius, metres, above 0.'), exclusiveMinimum: 0 },
    length: num("A capsule's straight part, metres, 0 and up.", 0),
    rotation: {
      type: 'array',
      items: num('One component.'),
      minItems: 4,
      maxItems: 4,
      description: "A capsule's turn, a quaternion [x, y, z, w].",
    },
  },
  required: ['bone', 'kind', 'center', 'radius'],
})

/** An object's structured fields: its lighting channels, its stencil mask, its shadow body. */
const objectFields = (): Record<
  'lightingChannels' | 'customDepthStencilWriteMask' | 'shadowCapsules',
  JsonSchemaProperty
> => ({
  lightingChannels: {
    type: 'object',
    description:
      'The lighting channels the object is in: a light lights it, and its shadow holds it, only where they share a channel. Written whole.',
    properties: Object.fromEntries(
      LIGHTING_CHANNEL_NAMES.map((name) => [
        name,
        { ...flag(`Whether the object is in ${name}.`), default: DEFAULT_LIGHTING_CHANNELS[name] },
      ]),
    ),
  },
  customDepthStencilWriteMask: {
    anyOf: [
      { type: 'string', enum: ['default'], description: 'The whole stencil value.' },
      {
        type: 'integer',
        enum: CUSTOM_DEPTH_STENCIL_WRITE_MASKS.filter((mask) => mask !== 'default'),
        description: 'The value under this mask: 255, or one bit.',
      },
    ],
    default: 'default',
    description:
      "How the object's pixels write `customDepthStencilValue` into the custom stencil, where it is in front among the objects that ask.",
  },
  shadowCapsules: {
    type: 'array',
    items: shadowShape(),
    description:
      'The spheres and capsules, fitted to the bones, that cast the capsule shadows of a skinned object; none by default. Written whole.',
  },
})

/**
 * The fields the engine types as an object, a tuple, a list or a mixed union — which a form read
 * from the declarations alone cannot draw —, as JSON-schema properties: what each holds, its
 * members, bounds and defaults. `body` holds `obj.physics` options' (`PhysicsBodyOptions`),
 * `object` an object's own (`Object3D`).
 */
export const STRUCTURED_FIELDS_SCHEMA = /* @__PURE__ */ (() => ({
  body: bodyFields(),
  object: objectFields(),
}))()
