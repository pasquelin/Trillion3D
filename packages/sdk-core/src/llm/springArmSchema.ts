/**
 * The schema of the engine's spring arm (`world.controls.arm…`, a possessed pawn's `arm`): each
 * field's kind, meaning, unit and whether it may be unset as its declaration says them, and the
 * bounds of its numbers as Unreal clamps them (`SPRING_ARM_RULES`) — the table printed from
 * `SpringArmSettings` (`OBJECT_DEFAULTS_SCHEMA.fields.SpringArmSettings`), the one source of
 * them —, at Unreal's arm component's default (`SPRING_ARM_DEFAULTS`), the
 * character's said where it differs (`CHARACTER_ARM_DEFAULTS`), as `RAGDOLL_SCHEMA` publishes a
 * ragdoll's. The table holds no node, so the node the arm hangs from (`armParent`) is said here,
 * and the names of the probe's channel are the engine's list (`COLLISION_CHANNELS`), whose
 * numbered names its declaration reads as any word.
 */
import type { JsonSchemaProperty, ObjectFieldSchema } from './types.ts'
import { OBJECT_DEFAULTS_SCHEMA } from './objectDefaultsSchema.ts'
import { COLLISION_CHANNELS } from '../physics/collisionChannels.ts'
import { CHARACTER_ARM_DEFAULTS, type SpringArmSettings } from '../collision/springArmSettings.ts'
import { SPRING_ARM_DEFAULTS } from '../collision/springArmDefaults.ts'

type Field = keyof SpringArmSettings

/** The node the arm hangs from (`SpringArmSettings.armParent`), which no form writes as JSON. */
const PARENT: ObjectFieldSchema = {
  type: 'object',
  description:
    "The node the arm hangs from in place of the body — a bone of the model, a socket —, read where the frame draws it (Unreal's attach parent); null, the default, is the body. Taken out of the world, the arm falls back to the body.",
  nullable: true,
}

/** Field `name` as the printed table says it (`PARENT` for the node), the probe's channel named. */
function declared(name: Field): ObjectFieldSchema {
  if (name === 'armParent') return PARENT
  const printed = OBJECT_DEFAULTS_SCHEMA.fields.SpringArmSettings[name]!
  return name === 'armProbeChannel' ? { ...printed, enum: COLLISION_CHANNELS } : printed
}

/** Field `name` (`declared`) at Unreal's default, the character's said where it differs. */
function field(name: Field): ObjectFieldSchema {
  const unreal = SPRING_ARM_DEFAULTS[name],
    character = CHARACTER_ARM_DEFAULTS[name],
    schema = declared(name)
  const own = character === unreal ? '' : ` The character's arm defaults to ${String(character)}.`
  const given = unreal === null ? {} : { default: unreal as JsonSchemaProperty['default'] }
  return { ...schema, ...given, description: `${schema.description}${own}` }
}

/** The schema of each field of the spring arm, by name. */
type FieldSchemas = {
  // Over the settings' own keys, never a `Record` of them: each keeps its comment there.
  readonly [K in keyof SpringArmSettings]-?: ObjectFieldSchema
}

/** The spring arm's fields, by name (`SpringArmSettings`). */
export const SPRING_ARM_SCHEMA: FieldSchemas = /* @__PURE__ */ (() =>
  Object.fromEntries(
    (Object.keys(SPRING_ARM_DEFAULTS) as Field[]).map((name) => [name, field(name)]),
  ) as FieldSchemas)()
