/**
 * The schema of the engine's spring arm (`world.controls.arm…`, a possessed pawn's `arm`): every
 * field, its kind, its default — Unreal's arm component's (`SPRING_ARM_DEFAULTS`), the character's
 * where it differs (`CHARACTER_ARM_DEFAULTS`) — and its meaning, as `RAGDOLL_SCHEMA` publishes a
 * ragdoll's. Lengths in metres, angles in radians, speeds per second, times in seconds.
 */
import type { JsonSchemaProperty } from './types.ts'
import { COLLISION_CHANNELS } from '../physics/collisionChannels.ts'
import { CHARACTER_ARM_DEFAULTS, type SpringArmSettings } from '../collision/springArmSettings.ts'
import { SPRING_ARM_DEFAULTS } from '../collision/springArmDefaults.ts'

type Field = keyof SpringArmSettings

/** Each field's kind and meaning; its defaults are added from the tables. */
const FIELDS: Record<Field, Omit<JsonSchemaProperty, 'default'>> = {
  armLength: {
    type: 'number',
    minimum: 0,
    unit: 'metres',
    description:
      "Metres the camera stands behind the arm's origin along its turn (Unreal's TargetArmLength); 0 is the origin itself, first person.",
  },
  armOffset: offset(
    "The camera moved off the arm's end in the arm's frame, [right, up, back] metres (Unreal's SocketOffset).",
  ),
  armTargetOffset: offset(
    "The arm's origin moved in the world, [x, y, z] metres, turning with nothing (Unreal's TargetOffset).",
  ),
  armPivot: offset(
    "Where the arm hangs, a point in its parent's frame, metres (Unreal's relative location), or null, the default: the character's eye or a pawn's body's origin. A character's frame is its feet turned by its yaw alone, lowered on a crouch as the eye is.",
  ),
  armParent: {
    type: 'object',
    description:
      "The node the arm hangs from in place of the body — a bone of the model, a socket —, read where the frame draws it (Unreal's attach parent), or null, the default: the body. Taken out of the world, the arm falls back to the body.",
  },
  armPitch: {
    type: 'number',
    unit: 'radians',
    description:
      "The arm's pitch, radians, negative looking down: a number holds it whatever is inherited (a top view); null, the default, takes it as armInheritPitch says.",
  },
  armFollowsLook: {
    type: 'boolean',
    description:
      "Whether the arm turns as the player's look rather than as its parent (Unreal's bUsePawnControlRotation).",
  },
  armInheritPitch: inherit('pitch', 'level'),
  armInheritYaw: inherit('yaw', 'facing -z'),
  armInheritRoll: inherit('roll', 'upright'),
  armCollision: {
    type: 'boolean',
    description:
      "With physics, whether the arm shortens so the camera stops short of what blocks armProbeChannel (Unreal's bDoCollisionTest).",
  },
  armProbeRadius: {
    type: 'number',
    minimum: 0,
    unit: 'metres',
    description: "Radius of the sphere swept along the arm, metres (Unreal's ProbeSize).",
  },
  armProbeChannel: {
    type: 'string',
    enum: COLLISION_CHANNELS,
    description: "The collision channel the arm's sphere is swept in (Unreal's ProbeChannel).",
  },
  armLag: {
    type: 'boolean',
    description:
      "Whether the arm's origin lags behind its pivot (Unreal's bEnableCameraLag), in first person too.",
  },
  armLagSpeed: speed("how fast the origin catches up (Unreal's CameraLagSpeed)"),
  armLagMaxDistance: {
    type: 'number',
    minimum: 0,
    unit: 'metres',
    description:
      "Farthest the origin lags behind its pivot, metres; 0 holds none (Unreal's CameraLagMaxDistance).",
  },
  armRotationLag: {
    type: 'boolean',
    description:
      "Whether the arm's turn lags behind what it follows (Unreal's bEnableCameraRotationLag).",
  },
  armRotationLagSpeed: speed("how fast the turn catches up (Unreal's CameraRotationLagSpeed)"),
  armLagSubstepping: {
    type: 'boolean',
    description:
      "Whether a lag is lived in sub-steps of at most armLagMaxTimeStep (Unreal's bUseCameraLagSubstepping).",
  },
  armLagMaxTimeStep: {
    type: 'number',
    minimum: 1 / 200,
    unit: 'seconds',
    description: "The longest sub-step of a lag, seconds (Unreal's CameraLagMaxTimeStep).",
  },
  armDrawLagMarkers: {
    type: 'boolean',
    description:
      "Whether a lagging arm draws its pivot (green), where its lag holds it (yellow) and the line between (red while the max distance holds it) through the world's guides (Unreal's bDrawDebugLagMarkers).",
  },
}

/** Three numbers meaning `description`, metres. */
function offset(description: string): Omit<JsonSchemaProperty, 'default'> {
  return {
    type: 'array',
    items: { type: 'number', description: 'One component, metres.' },
    minItems: 3,
    maxItems: 3,
    unit: 'metres',
    description,
  }
}

/** Whether the arm takes its `axis`, else holds it `held`. */
function inherit(axis: string, held: string): Omit<JsonSchemaProperty, 'default'> {
  return {
    type: 'boolean',
    description: `Whether the arm takes its ${axis} from the look or its parent; false holds it ${held} (Unreal's bInherit${axis[0].toUpperCase()}${axis.slice(1)}).`,
  }
}

/** A lag's speed, per second, meaning `what`. */
function speed(what: string): Omit<JsonSchemaProperty, 'default'> {
  return {
    type: 'number',
    minimum: 0,
    description: `With its lag on, ${what}, per second; 0 catches up at once.`,
  }
}

/** The field `name` with its default, and the character's where it differs. */
function field(name: Field): JsonSchemaProperty {
  const unreal = SPRING_ARM_DEFAULTS[name],
    character = CHARACTER_ARM_DEFAULTS[name]
  const own = character === unreal ? '' : ` The character's arm defaults to ${String(character)}.`
  const { description, ...rest } = FIELDS[name]
  const given = unreal === null ? {} : { default: unreal as JsonSchemaProperty['default'] }
  return { ...rest, ...given, description: `${description}${own}` }
}

/** The schema of each field of the spring arm, by name. */
type FieldSchemas = {
  // Over the settings' own keys, never a `Record` of them: each keeps its comment there.
  -readonly [K in keyof SpringArmSettings]-?: JsonSchemaProperty
}

/** The spring arm's fields, by name (`SpringArmSettings`). */
export const SPRING_ARM_SCHEMA: FieldSchemas = /* @__PURE__ */ (() =>
  Object.fromEntries(
    (Object.keys(FIELDS) as Field[]).map((name) => [name, field(name)]),
  ) as FieldSchemas)()
