/**
 * The schema of a ragdoll (`model.ragdoll`): every field of its asset — a part, its joint — and
 * every control a page or the Physics Asset editor sets, each with its kind, default, bounds and
 * meaning, read from the tables the runtime holds them by (`../physics/ragdoll/ragdollSpec.ts`,
 * `DEFAULT_PHYSICS_BUDGET`), as `SKY_SCHEMA` and `STRUCTURED_FIELDS_SCHEMA` publish theirs.
 */
import type { JsonSchemaProperty } from './types.ts'
import { ragdollFormOption } from './ragdollOptionSchema.ts'
import { withUnits } from './schemaParts.ts'
import { DEFAULT_PHYSICS_BUDGET } from '../physics/options.ts'
import {
  RAGDOLL_CONTROLS,
  RAGDOLL_EVENTS,
  RAGDOLL_GUIDE_COLOURS,
  RAGDOLL_MODES,
  RAGDOLL_PART_BOUNDS,
  RAGDOLL_REFLEXES,
  RAGDOLL_ROLES,
  type RagdollReflexName,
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

/** A reflex of `RAGDOLL_REFLEXES` meaning `description`. */
const reflex = (name: RagdollReflexName, description: string): JsonSchemaProperty => ({
  type: 'number',
  ...RAGDOLL_REFLEXES[name],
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
const PART_FIELDS: Record<string, JsonSchemaProperty> = {
  bone: {
    type: 'integer',
    minimum: 0,
    description:
      'The skeleton rank of the bone it moves; one part a bone. What binds it when it names none (boneName).',
  },
  boneName: {
    type: 'string',
    description:
      "The name of the bone it moves, not empty: what binds it on any skeleton, whatever rank its bone has there (a file saved again ranks its nodes anew), as Unreal's body names its bone. Left out, bone alone binds it.",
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

/** One part of a ragdoll's asset (`PART_FIELDS`), each number counted in a unit marked it, as
 *  Unreal's `meta=(Units=…)`: its capsule's and its joint's place and size in metres, its mass in
 *  kilograms, its joint's limits in radians. */
const PART = withUnits(PART_FIELDS, {
  center: 'metres',
  radius: 'metres',
  halfHeight: 'metres',
  mass: 'kilograms',
  joint: {
    position: 'metres',
    normalHalfCone: 'radians',
    planeHalfCone: 'radians',
    twistMin: 'radians',
    twistMax: 'radians',
  },
})

/** A colour of the guides (`RAGDOLL_GUIDE_COLOURS`) meaning `description`. */
const guideColour = (
  name: keyof typeof RAGDOLL_GUIDE_COLOURS,
  description: string,
): JsonSchemaProperty => ({
  type: 'string',
  default: RAGDOLL_GUIDE_COLOURS[name],
  description: `${description} A colour: a CSS name or #rrggbb.`,
})

/** The schema of a ragdoll: its asset's part and joint, its controls, a part's controls, a
 *  recovery, its reflexes and the clips it gets up by, the events it tells, the settings it is
 *  fitted with at run time, its guides' colours, and the physics budget of ragdolls simulated at
 *  once. */
export const RAGDOLL_SCHEMA = {
  part: PART,
  ragdoll: {
    mode: {
      type: 'string',
      enum: RAGDOLL_MODES,
      default: 'animated',
      description:
        "'animated': kinematic, its parts follow the animation and push what they meet; 'active': driven toward the animation by its muscles and its hold, it reacts to hits and still looks animated; 'limp': a plain ragdoll. Set 'animated' from another, it is back on the animation at once, its bodies put there still, a paused world's too: the Physics Asset editor's simulation stop.",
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
    seconds: {
      ...control('recover', 'Seconds the drawn pose blends back into the animation over, eased.'),
      unit: 'seconds',
    },
  },
  reflexes: {
    balance: reflex(
      'balance',
      "'active', its legs simulated: keeps the centre of mass over the feet as a linear inverted pendulum — the centre of pressure set at the capture point plus its error to the animation's centre, held within the planted feet's polygon, then the hips' reach (4 cm at 1), the trunk bending away —; past that, a step lands the ankle at the capture point; a step longer than 0.8 leg × balance, four in a row, no foot down, the trunk tilted past 60° or the pelvis dropped a third of a leg lose the balance: it falls.",
    ),
    brace: reflex(
      'brace',
      "Falling: the impact is predicted along the chest's ballistic path cast through the scene; the hands reach for it beside the shoulders by two-bone IK, shoulders strong, elbows softening as the impact comes so they absorb it.",
    ),
    protectHead: reflex(
      'protectHead',
      "Falling with the head's predicted impact first, or hit on the head (a moving body striking it too): the hands go beside the head on its impact side, elbows out, and the chin drops toward the chest.",
    ),
    writhe: reflex(
      'writhe',
      'Lying after the fall: each joint swings weakly about the pose it came to rest in, the motion fading over three seconds × writhe; then it relaxes and tells it is at rest, face up or down.',
    ),
    getUp: reflex(
      'getUp',
      "'active', at rest after a fall of its own: after (1 − getUp) × 2 s, the model is turned and moved so that the get-up clip of its side (getUpClips), else its animation, lies where its body does, and the pose blends into it; then it is 'active' again.",
    ),
    stagger: reflex(
      'stagger',
      'A hit makes the part struck and those hanging from it yield — their muscle and hold let go by stagger × the hit over their weight at 2 m/s, fading over 0.4 s —, and the balance steps to catch the push: a small hit staggers, a hard one fells. A moving body striking a part is a hit once its blow would move what it struck at 0.5 m/s.',
    ),
  },
  getUpClips: {
    faceUp: {
      type: 'object',
      description:
        'The clip a ragdoll lying on its back gets up by, played once from its first frame, which lies as the body does; none: it gets up in place.',
    },
    faceDown: {
      type: 'object',
      description:
        'The clip a ragdoll lying on its front gets up by, played once from its first frame; none: it gets up in place.',
    },
  },
  on: {
    event: {
      type: 'string',
      enum: RAGDOLL_EVENTS,
      description:
        "What a ragdoll tells: 'stumbled' a step to catch its balance (once a stagger), 'lostBalance', 'braced' a hand on the ground in its fall, 'fallen' its root below half its standing height, 'settled' every part at rest, 'gotUp' up again after its get-up.",
    },
  },
  fit: {
    ragdoll: {
      ...ragdollFormOption,
      description:
        "The settings ragdoll.refit and ragdoll.fitPart fit with, a compile's ragdoll option: the compiler itself fits the model's sources in the page, the very rules of a compile. fitPart makes its bone a part whatever its size or name, from the vertices it holds and those of the bones below it that hold none, as Unreal's editor adds a body to a bone.",
    },
  },
  guides: {
    capsule: guideColour('capsule', "Each part's capsule (helper.ragdoll)."),
    joint: guideColour('joint', "Each joint's swing cone, on its parent part."),
    selected: guideColour(
      'selected',
      'The capsule or cone shown selected (guides.select): Unreal’s editor selection colour.',
    ),
    hovered: guideColour(
      'hovered',
      'The capsule or cone under the pointer (guides.hover) unless it is the one selected.',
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
