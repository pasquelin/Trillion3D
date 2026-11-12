/**
 * The schema of a ragdoll (`model.ragdoll`): every field of its asset — a part, its joint, its
 * tuning — and every control a page or the Physics Asset editor sets, each with its kind, default,
 * bounds and meaning, read from the tables the runtime holds them by
 * (`../physics/ragdoll/ragdollSpec.ts`, `ragdollTuning.ts`, `DEFAULT_PHYSICS_BUDGET`), as
 * `SKY_SCHEMA` and `STRUCTURED_FIELDS_SCHEMA` publish theirs.
 */
import type { SettingUnit } from './fieldUnits.ts'
import type { JsonSchemaProperty } from './types.ts'
import { ragdollFormOption } from './ragdollOptionSchema.ts'
import { withUnits } from './schemaParts.ts'
import { DEFAULT_PHYSICS_BUDGET } from '../physics/options.ts'
import { RAGDOLL_ACT_NAMES } from '../physics/ragdoll/ragdollActs.ts'
import { RAGDOLL_BEHAVIOURS, RAGDOLL_STATES } from '../physics/ragdoll/ragdollBehaviours.ts'
import {
  RAGDOLL_CENTRE_BOUNDS,
  RAGDOLL_CONTROLS,
  RAGDOLL_DAMPING,
  RAGDOLL_EVENTS,
  RAGDOLL_GRIP,
  RAGDOLL_GUIDE_COLOURS,
  RAGDOLL_MODES,
  RAGDOLL_PART_BOUNDS,
  RAGDOLL_REFLEXES,
  RAGDOLL_ROLES,
  RAGDOLL_SHOT,
  RAGDOLL_SHOT_ARM_MODES,
  RAGDOLL_SHOT_ARMS_DEFAULT,
  RAGDOLL_SOFT_BOUNDS,
  type RagdollReflexName,
} from '../physics/ragdoll/ragdollSpec.ts'
import {
  RAGDOLL_TUNING,
  type RagdollTuningSpec,
  type RagdollTuningUnit,
} from '../physics/ragdoll/ragdollTuning.ts'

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

/** A number of `bounds` — its default and bounds, a table's entry — meaning `description`. */
const number = (
  bounds: { default?: number; minimum?: number; maximum?: number; exclusiveMinimum?: number },
  description: string,
): JsonSchemaProperty => ({ type: 'number', ...bounds, description })

/** What each tuning unit counts. */
const UNITS: Record<RagdollTuningUnit, string> = {
  ratio: 'a plain number',
  count: 'a whole number',
  seconds: 'seconds',
  hertz: 'hertz',
  kilogramsPerCubicMetre: 'kg/m³',
  megapascals: 'megapascals',
  radians: 'radians',
  radiansPerSecond: 'radians a second',
  legs: "the body's legs (measures.leg)",
  arms: "the body's arms (measures.arm)",
  heights: "the body's heights (measures.height)",
  legsPerSecond: "the body's legs a second (measures.leg)",
}

/** The unit a form shows beside a tuning value: a time's, a rate's, an angle's or a density's; a
 *  plain number, a count and a length of the body's own carry none. */
const SHOWN: Partial<Record<RagdollTuningUnit, SettingUnit>> = {
  seconds: 'seconds',
  hertz: 'hertz',
  kilogramsPerCubicMetre: 'kilogramsPerCubicMetre',
  radians: 'radians',
  radiansPerSecond: 'radiansPerSecond',
}

/** Each behaviour of `RAGDOLL_TUNING` and its values, each by its unit and bounds. */
const TUNING = Object.fromEntries(
  Object.entries(RAGDOLL_TUNING as Record<string, Record<string, RagdollTuningSpec>>).map(
    ([group, values]) => [
      group,
      {
        type: 'object',
        description: `The values fitting ${group} to the body.`,
        properties: Object.fromEntries(
          Object.entries(values).map(([name, { default: value, minimum, maximum, unit }]) => [
            name,
            {
              ...number(
                { default: value, minimum, maximum },
                `${group}.${name}, in ${UNITS[unit]}: lengths scaled to the body it drives.`,
              ),
              ...(SHOWN[unit] && { unit: SHOWN[unit] }),
            },
          ]),
        ),
      } satisfies JsonSchemaProperty,
    ],
  ),
)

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
  planeCentre: number(
    { default: 0, ...RAGDOLL_CENTRE_BOUNDS.planeCentre },
    "The swing cone's middle's turn about planeAxis, radians, its twist axis toward planeAxis × twistAxis: the part at the middle is the part at rest turned by R(planeAxis, planeCentre) · R(twistAxis × planeAxis, normalCentre), in its bone frame — a knee bending 140° one way is a cone of 70° whose middle is 70° into its bend, as Unreal's constraint offsets its frame. With planeHalfCone, within π.",
  ),
  normalCentre: number(
    { default: 0, ...RAGDOLL_CENTRE_BOUNDS.normalCentre },
    "The swing cone's middle's turn about twistAxis × planeAxis, radians, applied before planeCentre's; with normalHalfCone, within π.",
  ),
  soft: {
    type: 'object',
    properties: {
      margin: number(
        RAGDOLL_SOFT_BOUNDS.margin,
        'How far before a limit its spring begins, radians; one wider than half the joint’s narrowest free range acts as that half, and a cone or twist held locked has none.',
      ),
      frequency: number(RAGDOLL_SOFT_BOUNDS.frequency, "The spring's frequency, Hz."),
      damping: number(RAGDOLL_SOFT_BOUNDS.damping, "The spring's damping ratio."),
    },
    description:
      "Its soft limit, Unreal's soft constraint: within margin of its cone or a twist limit, a spring on what hangs from the joint turns it back, so a limb slows into its limit; the limits stay hard. Left out, they alone stop it.",
  },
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
    planeCentre: 'radians',
    normalCentre: 'radians',
    soft: { margin: 'radians', frequency: 'hertz' },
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
 *  recovery, its reflexes, damping, a shot's reactions, a grab's and a weapon's options, its
 *  tuning by behaviour and the measures its lengths are counted in, the clips it gets up by, the
 *  events it tells, the settings it is fitted with at run time, its guides' colours, and the
 *  physics budget of ragdolls simulated at once. */
export const RAGDOLL_SCHEMA = {
  part: PART,
  /** The ragdoll's own controls: its mode, the strength of every part's muscle and its hold. */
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
  /** A part's own controls: its muscle strength and how much of its simulation is drawn. */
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
  /** How a ragdoll that is recovered blends its drawn pose back into the animation. */
  recover: {
    seconds: {
      ...control('recover', 'Seconds the drawn pose blends back into the animation over, eased.'),
      unit: 'seconds',
    },
  },
  /** The reflexes a ragdoll performs by itself: balance, bracing, head protection, writhing,
   *  getting up, stagger, teetering, going over a wall and windmilling. */
  reflexes: {
    balance: reflex(
      'balance',
      "'active', its legs simulated: keeps the centre of mass over the feet as a linear inverted pendulum — the centre of pressure set at the capture point plus its error to the animation's centre, held within the planted feet's polygon, then the hips' reach (4 cm at 1), the trunk bending away —; past that, a step lands the ankle at the capture point; a step longer than 0.8 leg × balance, four in a row, no foot down, the trunk tilted past 60° or the pelvis dropped a third of a leg lose the balance: it falls.",
    ),
    brace: reflex(
      'brace',
      "Falling: the impact is predicted along the chest's ballistic path cast through the scene; the hands reach for it beside the shoulders by two-bone IK, shoulders strong, elbows softening as the impact comes so they absorb it; 'braced' while a hand is down on a surface, until it lies.",
    ),
    protectHead: reflex(
      'protectHead',
      "Falling with the head's predicted impact first, or hit on the head (a moving body striking it too): the hands go beside the head on its impact side, elbows out, and the chin drops toward the chest.",
    ),
    writhe: reflex(
      'writhe',
      'Lying after the fall: each joint swings weakly about the pose it came to rest in — tuning.writhe.angle at first, the slowest every tuning.writhe.period, at tuning.writhe.tone of its muscle —, the motion fading over tuning.writhe.time × writhe; then it relaxes and tells it is at rest, face up or down.',
    ),
    getUp: reflex(
      'getUp',
      "'active', at rest after a fall of its own: after (1 − getUp) × tuning.getUp.wait, the model is turned and moved so that the get-up clip of its side (getUpClips), else its animation, lies where its body does, and the pose blends into it over tuning.getUp.blend; then it is 'active' again.",
    ),
    stagger: reflex(
      'stagger',
      'A hit makes the part struck and those hanging from it yield — their muscle and hold let go by stagger × the hit over their mass at tuning.stagger.speed, fading over tuning.stagger.time —, and the balance steps to catch the push: a small hit staggers, a hard one fells. A moving body striking a part is a hit once its blow would move what it struck at tuning.stagger.struck × tuning.stagger.speed (0.5 m/s on an adult).',
    ),
    teeter: reflex(
      'teeter',
      "Balancing at a drop deeper than tuning.teeter.drop: no step lands past the edge; its weight running past its feet, it is held back, leaning tuning.teeter.lean away from the edge, arms out (circling with windmill), until it steadies or its momentum carries it past tuning.teeter.reach and over ('teetering').",
    ),
    overWall: reflex(
      'overWall',
      "Its balance lost against a wall within tuning.overWall.reach along its fall, its top between tuning.overWall.low above the feet and its chest: it goes over, trunk bent tuning.overWall.bend across the top, turned about it at tuning.overWall.spin at most and carried along the fall, legs lifted after, for tuning.overWall.time at most ('overWall').",
    ),
    windmill: reflex(
      'windmill',
      "Falling with more than 1.15 × a standing fall's time before its chest lands (√(2h/g), h the chest's height: some 0.6 s for an adult), or held back at an edge: its arms circle the way its body turns — at an edge, the way it would tip over it —, tuning.windmill.gain rad/s a rad/s of spin, between tuning.windmill.slow and fast, taking its spin, until the brace takes them.",
    ),
  },
  /** How a ragdoll's motion decays: the linear and angular damping of each part per second, and
   *  the tumble damping past a spin threshold. */
  damping: {
    linear: number(
      RAGDOLL_DAMPING.linear,
      "The share of its speed each part's body loses a second (Unreal's linear damping).",
    ),
    angular: number(
      RAGDOLL_DAMPING.angular,
      "The share of its spin each part's body loses a second (Unreal's angular damping).",
    ),
    tumble: number(
      RAGDOLL_DAMPING.tumble,
      'The share a second the whole body loses of its spin about its centre of mass past tumbleAbove — a somersault, a cartwheel —; 0 tumbles freely.',
    ),
    tumbleAbove: {
      ...number(RAGDOLL_DAMPING.tumbleAbove, 'The spin, rad/s, a tumble is damped above.'),
      unit: 'radiansPerSecond',
    },
  },
  /** How a ragdoll reacts to a shot: the snap, spin, guts, knees, look and arms settings. */
  shot: {
    snap: number(
      RAGDOLL_SHOT.snap,
      "The flinch as the bullet lands: the struck part's joint twitches away from the shot (tuning.shot.snapAngle at its peak, snapTime in), each joint up to the pelvis less, the other way; no momentum added.",
    ),
    spin: number(
      RAGDOLL_SHOT.spin,
      "A hit off the body's axis turns it about its height, more the farther off, its balance off as well: the turn its legs give it through a foot on the ground, its stance turned back to the animation's heading after at tuning.shot.turnBack at most; in the air the bullet's own push alone turns it.",
    ),
    guts: number(
      RAGDOLL_SHOT.guts,
      'A hit in the belly — the pelvis or the spine, from the front — doubles it over, spine and neck bent forward, knees giving.',
    ),
    knees: number(
      RAGDOLL_SHOT.knees,
      "A moment after the shot, or as it loses its balance, an 'active' ragdoll on its feet drops to its knees and stays a moment — a hard shove topples it — before it goes limp and falls on ('kneeled').",
    ),
    look: number(
      RAGDOLL_SHOT.look,
      "Its head turns to the wound, then to where the shot came from: below 1, that share of the way there from where the page's look holds it (lookAt), else from the animation's.",
    ),
    arms: {
      type: 'string',
      enum: RAGDOLL_SHOT_ARM_MODES,
      default: RAGDOLL_SHOT_ARMS_DEFAULT,
      description:
        "Its arms, a reaction time after the bullet: 'wound', the nearer free hand pressed on the wound (none for a wound on the back of its trunk); 'brace', both held out toward where it falls, and down; 'windmill', circling; 'aim', kept on their aim; 'none', the animation's. A hand that holds a weapon, grips, reaches for a grab or is held by a joint the page made keeps to it; falling, they give way to the brace.",
    },
  },
  /** A ragdoll's grab: the hand that reaches, the pull it lets go at, how far arms bend. */
  grab: {
    hands: {
      type: 'integer',
      enum: [-1, 0, 1],
      default: 0,
      description: 'The hand that reaches: -1 the left, 1 the right, 0 both.',
    },
    strength: {
      ...number(
        RAGDOLL_GRIP.strength,
        'The pull, newtons, past which a gripping hand lets go — one holding fast what it carries counts its twist too, as the pull it makes at the fingers —; 0 never lets go.',
      ),
      unit: 'newtons',
    },
    pull: number(
      RAGDOLL_GRIP.pull,
      'How far the gripping arms bend to lift the body, from 0 (each keeps the shape it gripped with: it hangs at arm’s length) to 1 (a pull-up).',
    ),
  },
  /** A weapon a ragdoll holds: where its line of fire leaves it, its direction and the other
   *  hand's support point. */
  weapon: {
    muzzle: {
      ...vector(
        "Where the weapon's line of fire leaves it, in its object's frame, metres; [0, 0, 0] by default.",
      ),
      unit: 'metres',
    },
    direction: vector('The way its line of fire goes, in its frame; [0, 0, 1] by default.'),
    support: vector(
      "Where the other hand holds it, in its frame — a rifle's fore-end —; left out, one hand alone holds it.",
    ),
  },
  tuning: TUNING,
  /** The body's lengths in metres that its tuning is counted in: its height, leg and arm. */
  measures: withUnits(
    {
      height: number(
        { exclusiveMinimum: 0 },
        "The body at rest, metres, from its lowest capsule to the top of its head: tuning's heights.",
      ),
      leg: number(
        { exclusiveMinimum: 0 },
        "From a hip's joint to the sole — its calf's, with no foot —, metres, the legs' mean: tuning's legs; 0.53 of the height for a body with no leg.",
      ),
      arm: number(
        { exclusiveMinimum: 0 },
        "From a shoulder's joint to the hand's tip — its forearm's, with no hand —, metres, the arms' mean: tuning's arms; 0.44 of the height for a body with no arm.",
      ),
    },
    { height: 'metres', leg: 'metres', arm: 'metres' },
  ),
  /** The behaviours a ragdoll performs or shows, by their id and the state they end in. */
  behaviours: {
    id: {
      type: 'string',
      enum: RAGDOLL_BEHAVIOURS.map((row) => row.id),
      description:
        "A behaviour of the catalogue (RAGDOLL_BEHAVIOURS): ragdoll.perform(id, params?) starts it by its trigger — a reflex's weight, a shot with one reaction, a call, a setting, an act, a group of the tuning —, each param at its row's default unless given; ragdoll.show(id, params?) plays it whole — the reflexes its row sets, its trigger, then what its row does to the body. 'attach' is a joint the page adds to the world: both refuse it.",
    },
    state: {
      type: 'string',
      enum: RAGDOLL_STATES,
      description:
        "What ragdoll.is(state) reads, as the simulation last told: 'standing' on its feet — neither limp, fallen, its balance lost, nor on its knees —, else what its reflexes tell. A row's `ends` is the state its showing ends in.",
    },
  },
  /** The acts an 'active' ragdoll is asked to do, by their name. */
  acts: {
    name: {
      type: 'string',
      enum: RAGDOLL_ACT_NAMES,
      description:
        "An act of the table (RAGDOLL_ACTS, each with its summary): ragdoll.act(name, options?) asks it of an 'active' ragdoll — a 'limp' one takes what asks no balance of it —, options what the act takes (RAGDOLL_ACTS[name].takes): toward a way, at a point, object what it is about, random a way of its own, part and side, weight from 0 to 1, value its own number in the unit and bounds RAGDOLL_ACTS[name].value gives; several run at once. ragdoll.act(name, null) lets go of a held one, one over by itself starts anew each time it is asked; ragdoll.acting(name) reads whether it is held.",
    },
  },
  /** The clips a ragdoll gets up by from its back or from its front. */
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
  /** The events a ragdoll reports to the page, by their name. */
  on: {
    event: {
      type: 'string',
      enum: RAGDOLL_EVENTS,
      description:
        "What a ragdoll tells: 'stumbled' a step to catch its balance (once a stagger), 'lostBalance', 'braced' a hand on the ground in its fall, 'fallen' its root below half its standing height, 'settled' every part at rest, 'gotUp' up again after its get-up, 'teetering' held back at a drop's edge, 'overWall' going over a low wall, 'grabbed' a hand gripping what grab reached for, 'released' the last grip let go, 'kneeled' down on its knees after a shot.",
    },
  },
  /** The settings a ragdoll is fitted with at run time, from a compile's ragdoll option. */
  fit: {
    ragdoll: {
      ...ragdollFormOption,
      description:
        "The settings ragdoll.refit and ragdoll.fitPart fit with, a compile's ragdoll option: the compiler itself fits the model's sources in the page, the very rules of a compile. fitPart makes its bone a part whatever its size or name, from the vertices it holds and those of the bones below it that hold none, as Unreal's editor adds a body to a bone.",
    },
  },
  /** The colours of a ragdoll's guides: its capsules, joints, selected and hovered ones. */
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
  /** The physics budget the ragdolls take: how many are simulated at once. */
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
