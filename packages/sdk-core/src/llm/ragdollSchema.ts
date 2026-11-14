/**
 * The schema of a ragdoll (`model.ragdoll`): every field of its asset — a part, its joint, its
 * tuning — and every control a page or the Physics Asset editor sets, each with its kind, default,
 * bounds and meaning, read from the tables the runtime holds them by
 * (`../physics/ragdoll/ragdollSpec.ts`, `ragdollTuning.ts`, `DEFAULT_PHYSICS_BUDGET`), as
 * `SKY_SCHEMA` and `STRUCTURED_FIELDS_SCHEMA` publish theirs.
 */
import { collisionProperty } from './bodyCollisionSchema.ts'
import type { SettingUnit } from './fieldUnits.ts'
import type { JsonSchemaProperty } from './types.ts'
import { ragdollFormOption } from './ragdollOptionSchema.ts'
import { RAGDOLL_STAGING_DOCS, RAGDOLL_TUNING_DOCS } from './ragdollTuningDocs.ts'
import { withUnits } from './schemaParts.ts'
import { COLLISION_CHANNELS } from '../physics/collisionChannels.ts'
import { DEFAULT_PHYSICS_BUDGET } from '../physics/options.ts'
import {
  RAGDOLL_ACT_NAMES,
  RAGDOLL_ACT_OPTIONS,
  RAGDOLL_ACT_READS,
  RAGDOLL_ACTS,
  type RagdollActSpec,
} from '../physics/ragdoll/ragdollActs.ts'
import { RAGDOLL_BEHAVIOURS, RAGDOLL_STATES } from '../physics/ragdoll/ragdollBehaviours.ts'
import { RAGDOLL_STAGING } from '../physics/ragdoll/ragdollStaging.ts'
import {
  RAGDOLL_ACT_WEIGHT,
  RAGDOLL_CENTRE_BOUNDS,
  RAGDOLL_CONTROLS,
  RAGDOLL_DAMPING,
  RAGDOLL_EVENT_MEANINGS,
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
  radiansPerSecondSquared: 'radians a second each second',
  legs: "the body's legs (measures.leg)",
  arms: "the body's arms (measures.arm)",
  heights: "the body's heights (measures.height)",
  legsPerSecond: "the body's legs a second (measures.leg)",
}

/** The unit a form shows beside a tuning value: a time's, a rate's, an angle's or a density's; a
 *  plain number, a count, a pressure (megapascals, a unit forms have none for) and a length or a
 *  speed of the body's own carry none. */
const SHOWN: Partial<Record<RagdollTuningUnit, SettingUnit>> = {
  seconds: 'seconds',
  hertz: 'hertz',
  kilogramsPerCubicMetre: 'kilogramsPerCubicMetre',
  radians: 'radians',
  radiansPerSecond: 'radiansPerSecond',
}

/** The units of the body's own: a value in one is scaled to the body it drives. */
const BODY_UNITS: readonly RagdollTuningUnit[] = ['legs', 'arms', 'heights', 'legsPerSecond']

/** A number of `spec` — a tuning value, an act's own number — meaning `means`: its default,
 *  bounds and the unit a form shows, its meaning naming its unit. */
const valued = (
  { default: value, minimum, maximum, unit }: RagdollTuningSpec,
  means: string,
): JsonSchemaProperty => ({
  ...number(
    { default: value, minimum, maximum },
    `${means} In ${UNITS[unit]}${BODY_UNITS.includes(unit) ? ', scaled to the body it drives' : ''}.`,
  ),
  ...(SHOWN[unit] && { unit: SHOWN[unit] }),
})

/** Each group of `table` and its values, each by its unit and bounds, its meaning its own
 *  documentation in the table (`docs`, by `group` and `group.name`) — a value's names the lengths
 *  and times of a person it stands for (a hop's 5 to 10 cm), which no unit of its own counts. */
const groupsOf = (table: object, docs: Readonly<Record<string, string>>) =>
  Object.fromEntries(
    Object.entries(table as Record<string, Record<string, RagdollTuningSpec>>).map(
      ([group, values]) => [
        group,
        {
          type: 'object',
          description: docs[group],
          properties: Object.fromEntries(
            Object.entries(values).map(([name, spec]) => [
              name,
              valued(spec, docs[`${group}.${name}`]),
            ]),
          ),
        } satisfies JsonSchemaProperty,
      ],
    ),
  )

/** Each behaviour of `RAGDOLL_TUNING` and its values (`groupsOf`). */
const TUNING = groupsOf(RAGDOLL_TUNING, RAGDOLL_TUNING_DOCS)
/** How a row of the catalogue is staged (`RAGDOLL_STAGING`, `RagdollStageOptions.staging`): each
 *  group and its values (`groupsOf`). */
const STAGING = groupsOf(RAGDOLL_STAGING, RAGDOLL_STAGING_DOCS)

/** Each option of `Ragdoll.act` (`RagdollActOptions`), its kind, bounds and meaning
 *  (`RAGDOLL_ACT_OPTIONS`); an act's own number apart (`actOptions`). */
const ACT_OPTION: Record<Exclude<keyof typeof RAGDOLL_ACT_OPTIONS, 'value'>, JsonSchemaProperty> = {
  weight: number(RAGDOLL_ACT_WEIGHT, RAGDOLL_ACT_OPTIONS.weight),
  toward: vector(RAGDOLL_ACT_OPTIONS.toward),
  at: { ...vector(RAGDOLL_ACT_OPTIONS.at), unit: 'metres' },
  object: { type: 'object', description: RAGDOLL_ACT_OPTIONS.object },
  random: { type: 'boolean', default: false, description: RAGDOLL_ACT_OPTIONS.random },
  part: { type: 'integer', minimum: 0, description: RAGDOLL_ACT_OPTIONS.part },
  twin: { type: 'boolean', default: false, description: RAGDOLL_ACT_OPTIONS.twin },
  side: { type: 'integer', enum: [-1, 0, 1], default: 0, description: RAGDOLL_ACT_OPTIONS.side },
}

/** The options the act `name` takes (`RAGDOLL_ACT_READS` of its `takes`), its own number among
 *  them with its default, bounds, unit and meaning (`RAGDOLL_ACTS[name].value`). */
function actOptions(name: (typeof RAGDOLL_ACT_NAMES)[number]): Record<string, JsonSchemaProperty> {
  const { takes, value } = RAGDOLL_ACTS[name] as RagdollActSpec
  const options: Record<string, JsonSchemaProperty> = { weight: ACT_OPTION.weight }
  for (const take of takes)
    for (const key of RAGDOLL_ACT_READS[take]) options[key] = ACT_OPTION[key]
  if (value) options.value = valued(value, `${RAGDOLL_ACT_OPTIONS.value} It is ${value.means}.`)
  return options
}

/** Every act (`RAGDOLL_ACTS`): what it does, how long it lasts, and the options it takes. */
const ACTS = Object.fromEntries(
  RAGDOLL_ACT_NAMES.map((name) => {
    const { summary, lasts } = RAGDOLL_ACTS[name] as RagdollActSpec
    const held = lasts === 'held' ? 'Held until let go of.' : 'Over by itself once started.'
    return [
      name,
      { type: 'object', description: `${summary} ${held}`, properties: actOptions(name) },
    ] as const
  }),
) as Record<string, JsonSchemaProperty>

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
    'Its mass, kilograms; simulated within a ratio of its parent’s, their sum kept, for stable joints.',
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
    collision: {
      ...collisionProperty(),
      description:
        "What its parts are to the other bodies and the queries while it lives, each part not given its own (partControl.collision) from the next step, what it now passes through or lay on it woken; the 'Ragdoll' profile as made: the physics body channel, the pawn and the visibility channel ignored.",
    },
    selfCollision: {
      type: 'boolean',
      default: true,
      description:
        'Whether its parts meet each other — each but its parent and those it overlaps at rest, as it is made: the pairs ragdoll.partsApart reads —; false, none of them does: a body folded, carried or crowded through itself. Either way, a part torn off is a body of its own: it meets every part it no longer hangs from, and the body’s own casts (its ground, a grab) meet it; partsApart lists no pair of a part torn off and one it left.',
    },
    struckBy: {
      type: 'array',
      items: {
        anyOf: [
          { type: 'string', enum: COLLISION_CHANNELS, description: 'A channel by its name.' },
          {
            type: 'integer',
            minimum: 0,
            maximum: COLLISION_CHANNELS.length - 1,
            description: 'A channel by its rank.',
          },
        ],
        description: 'An object type.',
      },
      description:
        "The object types of the moving bodies whose blows its stagger answers as hits — a thrown crate, a car (tuning.bump), each told (on('struck')) —; left out or null, every moving body's; an empty list, none: no moving body's blow counts, its parts still colliding as collision says. A static body's never is.",
    },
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
    pose: {
      type: 'object',
      description:
        "A part's own pose over what drives it, null for none: its joint turned so much more than its animation and acts turn it, every part below carried along, turned to at tuning.pose.speed and held within its joint's limits. A simulated part's; the root, which no joint holds, takes none.",
      properties: {
        plane: {
          ...control(
            'pose',
            "Its turn, in radians, about its joint's planeAxis: a compiled asset's flexion.",
          ),
          unit: 'radians',
        },
        normal: {
          ...control(
            'pose',
            "Its turn, in radians, about its joint's normal, twistAxis × planeAxis.",
          ),
          unit: 'radians',
        },
        twist: {
          ...control('pose', "Its turn, in radians, about its joint's twistAxis."),
          unit: 'radians',
        },
      },
    },
    collision: {
      ...collisionProperty(),
      description:
        "What a part's body is to the other bodies and the queries over its ragdoll's (ragdoll.collision) — a limb that passes through what the body meets —, from the next step; null, its ragdoll's.",
    },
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
      "'active', its legs simulated: keeps the centre of mass over the feet as a linear inverted pendulum — the centre of pressure set at the capture point plus its error to the animation's centre, held within the planted feet's polygon, then the hips' reach (4 cm at 1), the trunk bending away —; past that, a step lands the ankle at the capture point; a step longer than tuning.step.reach × balance, tuning.step.most in a row, no foot down, the trunk tilted past 60° or the pelvis dropped a third of a leg lose the balance: it falls.",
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
      "'active', at rest after a fall of its own: after (1 − getUp) × tuning.getUp.wait, the model is turned and moved so that the get-up clip of its side (getUpClips) lies where its body does, and the pose blends into it over tuning.getUp.blend; then it is 'active' again. With no clip for that side, it rises by its own muscles where it lies (the act rise, tuning.rise), its model set where it stands once up; too weak, it lies back and tries again after its wait.",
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
        'The pull, newtons, past which a gripping hand lets go: as given while tuning.grip.load is 0, the default; with a load set, less as the body’s strength and the hand’s endurance leave it. 0 sets none: the hand holds what tuning.grip lets it (as made, whatever it grips). A grab on a free body heavier than the ragdoll hangs from it; only the acts that bear a load (carry, pushPull, catchObject, carryBody, grabAndThrow, holdHands) hold fast at any weight.',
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
  /** The values a staged showing builds its scene by (`RAGDOLL_STAGING`), each with its doc. */
  staging: STAGING,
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
        "A behaviour of the catalogue (RAGDOLL_BEHAVIOURS): ragdoll.perform(id, params?) starts it by its trigger — a reflex's weight, a shot with one reaction, a call, a setting, an act (a gait's row setting its group of the tuning, its params, first; the acts its row asks along with it after it, each at its weight with the params it takes: a limp's injured leg, a worn-out walk's fatigue), a group of the tuning: the values given and those the row sets, no other —, each param at its row's default unless given, a row that strikes the body at params.at when given, the part it struck returned; ragdoll.show(id, params?) plays it on the body as it stands — the reflexes its row sets, its trigger, then what its row does to the body —: the state it starts from (from) and the scene it needs (needs) are the caller's to stage first — or, given the world, ragdoll.show(id, params, stimulus, world, { staging, another }) stages them itself first (its scene built about the body's place and heading, sized by its measures and RAGDOLL_STAGING; the body put on it and brought to its start: lying, gripping, aiming, hanging, carrying, seated, let go in the air) and resolves once shown, with what it built and dispose(). What a row sets — reflexes, damping, tuning — stays set (resetReflexes, resetDamping, resetTuning); a held act runs until act(name, null). 'attach' is a joint the page adds to the world: both refuse it.",
    },
    state: {
      type: 'string',
      enum: RAGDOLL_STATES,
      description:
        "What ragdoll.is(state) reads, as the simulation last told: 'standing' on its feet — neither limp, fallen, its balance lost, on its knees, carried, seated nor hanging —, 'gripLeft' and 'gripRight' each hand's own grip, 'settled' at rest and asked nothing since that may wake it, else what its reflexes and acts tell. A row's `ends` is the state its showing ends in.",
    },
  },
  /** The acts an 'active' ragdoll is asked to do, by their name. */
  acts: {
    name: {
      type: 'string',
      enum: RAGDOLL_ACT_NAMES,
      description:
        "An act of the table (RAGDOLL_ACTS, each with its summary): ragdoll.act(name, options?) asks it of an 'active' ragdoll — a 'limp' one takes what asks no balance of it —, options what the act takes (acts.options[name]: RAGDOLL_ACTS[name].takes): toward a way, at a point, object what it is about — one about its object's body waits for that body —, random a way of its own, part, twin the part's twin of the other side too, and side, weight from 0 to 1, value its own number in the unit and bounds RAGDOLL_ACTS[name].value gives; several run at once. ragdoll.act(name, null) lets go of a held one, one over by itself starts anew each time it is asked; ragdoll.acting(name) reads whether it is held.",
    },
    options: {
      type: 'object',
      description:
        'Each act by name: what it does, how long it lasts, and each option it takes with its kind, default, bounds, unit and meaning.',
      properties: ACTS,
    },
  },
  /** The clips a ragdoll gets up by from its back or from its front. */
  getUpClips: {
    faceUp: {
      type: 'object',
      description:
        'The clip a ragdoll lying on its back gets up by, played once from its first frame, which lies as the body does; none: it gets up by its own muscles (the act rise).',
    },
    faceDown: {
      type: 'object',
      description:
        'The clip a ragdoll lying on its front gets up by, played once from its first frame; none: it gets up by its own muscles (the act rise).',
    },
  },
  /** The events a ragdoll reports to the page, by their name. */
  on: {
    event: {
      type: 'string',
      enum: RAGDOLL_EVENTS,
      description: `What a ragdoll tells: ${RAGDOLL_EVENTS.map((event) => `'${event}' ${RAGDOLL_EVENT_MEANINGS[event]}`).join(', ')}.`,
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
