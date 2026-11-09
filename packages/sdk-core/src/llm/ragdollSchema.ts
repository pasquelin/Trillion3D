/**
 * The schema of a ragdoll (`model.ragdoll`): every field of its asset — a part, its joint — and
 * every control a page or the Physics Asset editor sets, each with its kind, default, bounds and
 * meaning, read from the tables the runtime holds them by (`../physics/ragdoll/ragdollSpec.ts`,
 * `DEFAULT_PHYSICS_BUDGET`), as `SKY_SCHEMA` and `STRUCTURED_FIELDS_SCHEMA` publish theirs.
 */
import type { JsonSchemaProperty } from './types.ts'
import { DEFAULT_PHYSICS_BUDGET } from '../physics/options.ts'
import {
  RAGDOLL_CONTROLS,
  RAGDOLL_MODES,
  RAGDOLL_PART_BOUNDS,
  RAGDOLL_ROLES,
} from '../physics/ragdoll/ragdollSpec.ts'

/** Three numbers meaning `description`. */
const vector = (description: string): JsonSchemaProperty => ({
  type: 'array',
  items: { type: 'number', description: 'One component.' },
  minItems: 3,
  maxItems: 3,
  description,
})

/** A number of the part's or joint's bounds `name` meaning `description`. */
const bounded = (
  name: keyof typeof RAGDOLL_PART_BOUNDS,
  description: string,
): JsonSchemaProperty => ({
  type: 'number',
  ...RAGDOLL_PART_BOUNDS[name],
  description,
})

/** A control of `RAGDOLL_CONTROLS` meaning `description`. */
const control = (name: keyof typeof RAGDOLL_CONTROLS, description: string): JsonSchemaProperty => ({
  type: 'number',
  ...RAGDOLL_CONTROLS[name],
  description,
})

/** The joint of a part to its parent part (`RagdollJoint`). */
const JOINT: Record<string, JsonSchemaProperty> = {
  position: vector(
    "Where the joint stands, in the part's bone frame at rest, metres: usually the bone's origin.",
  ),
  twistAxis: vector('The unit axis the part twists about, in its bone frame at rest.'),
  planeAxis: vector('A unit axis normal to twistAxis, in its bone frame at rest.'),
  normalHalfCone: bounded(
    'normalHalfCone',
    'How far the twist axis swings toward the plane axis, radians (half the cone).',
  ),
  planeHalfCone: bounded(
    'planeHalfCone',
    'How far the twist axis swings toward the axis normal to both, radians.',
  ),
  twistMin: bounded('twistMin', 'The least twist about the twist axis, radians.'),
  twistMax: bounded(
    'twistMax',
    'The most twist about the twist axis, radians; not below twistMin.',
  ),
}

/** One part of a ragdoll's asset (`RagdollPart`). */
const PART: Record<string, JsonSchemaProperty> = {
  bone: {
    type: 'integer',
    minimum: 0,
    description: 'The skeleton rank of the bone it moves; one part a bone.',
  },
  parent: {
    type: 'integer',
    minimum: -1,
    description:
      'The part it hangs from, by its rank, always before it; -1 for the root, the first part.',
  },
  role: {
    type: 'string',
    enum: RAGDOLL_ROLES,
    description:
      'What it is in a body: the reflexes find the pelvis, the head, the hands and the feet by it.',
  },
  side: {
    type: 'integer',
    enum: [-1, 0, 1],
    description: "-1 on the body's left, 1 on its right, 0 on its middle.",
  },
  center: vector("The capsule's centre in its bone's frame at rest, metres."),
  rotation: {
    type: 'array',
    items: { type: 'number', description: 'One component.' },
    minItems: 4,
    maxItems: 4,
    description:
      "The capsule's turn in its bone's frame at rest, a unit quaternion (x, y, z, w): its axis is the turned y.",
  },
  radius: bounded('radius', "The capsule's radius, metres."),
  halfHeight: bounded(
    'halfHeight',
    "Half the length of the capsule's cylinder, its caps excluded, metres; 0 is a sphere.",
  ),
  mass: bounded(
    'mass',
    'Its mass, kilograms; masses are evened along each chain, their sum kept, for stable joints.',
  ),
  joint: {
    type: 'object',
    properties: JOINT,
    description: "The swing-twist joint to its parent part; the root's is read by nothing.",
  },
}

/** The schema of a ragdoll: its asset's part and joint, its controls, a part's controls, a
 *  recovery and the physics budget of ragdolls simulated at once. */
export const RAGDOLL_SCHEMA = {
  part: PART,
  ragdoll: {
    mode: {
      type: 'string',
      enum: RAGDOLL_MODES,
      default: 'animated',
      description:
        "'animated': kinematic, its parts follow the animation and push what they meet; 'active': driven toward the animation by its muscles and its hold, it reacts to hits and still looks animated; 'limp': a plain ragdoll.",
    },
    strength: control(
      'strength',
      "Every part's muscle at once, a multiple of each one's strength.",
    ),
    hold: control(
      'hold',
      "In 'active', how firmly its parts are held at the animation's place in the world: 1 stands as animated, 0 leaves the muscles alone, which keep its shape but not its balance.",
    ),
  },
  partControl: {
    strength: control(
      'partStrength',
      "A part's muscle in 'active': its joint's motor toward the animated pose — 1 holds its limb out against three times its weight — and its share of the hold; 0 lets it hang.",
    ),
    blend: control(
      'blend',
      "How much of a part's simulation is drawn, 0 the animation alone, 1 its body alone; in 'active', a part of blend 0 is moved by the animation and holds its children.",
    ),
  },
  recover: {
    seconds: control(
      'recover',
      'Seconds the drawn pose blends back into the animation over, eased.',
    ),
  },
  budget: {
    ragdolls: {
      type: 'integer',
      minimum: 0,
      default: DEFAULT_PHYSICS_BUDGET.ragdolls,
      description:
        "Ragdolls simulated at once (world.budget.physics.ragdolls): past it the farthest from the eye are let go — an 'active' one moved by the animation, a 'limp' one asleep — as are those beyond world.physics.simulationRange.",
    },
  },
} as const satisfies Record<string, Record<string, JsonSchemaProperty>>
