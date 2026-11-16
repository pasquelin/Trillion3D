/**
 * The table holds no node, so the node the arm hangs from (`armParent`) is said here,
 * and the names of the probe's channel are the engine's list (`COLLISION_CHANNELS`), whose
 * numbered names its declaration reads as any word.
 */
import type { JsonSchemaProperty, ObjectFieldSchema } from './types.ts'
import { OBJECT_DEFAULTS_SCHEMA } from './objectDefaultsSchema.ts'
import { COLLISION_CHANNELS } from '../physics/llm.ts'
import { CHARACTER_ARM_DEFAULTS, type ArmCameraSettings } from '../collision/armCameraSettings.ts'
import { ARM_CAMERA_DEFAULTS } from '../collision/armCameraDefaults.ts'

type Field = keyof ArmCameraSettings

/** The node the arm hangs from (`ArmCameraSettings.armParent`), which no form writes as JSON. */
const PARENT: ObjectFieldSchema = {
  type: 'object',
  description:
    "The node the arm hangs from in place of the body — a bone of the model, a socket —, read where the frame draws it; null, the default, is the body. Taken out of the world, the arm falls back to the body.",
  nullable: true,
}

/** Field `name` as the printed table says it (`PARENT` for the node), the probe's channel named. */
function declared(name: Field): ObjectFieldSchema {
  if (name === 'armParent') return PARENT
  const printed = OBJECT_DEFAULTS_SCHEMA.fields.ArmCameraSettings[name]!
  return name === 'armProbeChannel' ? { ...printed, enum: COLLISION_CHANNELS } : printed
}

function field(name: Field): ObjectFieldSchema {
  const armDefault = ARM_CAMERA_DEFAULTS[name],
    character = CHARACTER_ARM_DEFAULTS[name],
    schema = declared(name)
  const own = character === armDefault ? '' : ` The character's arm defaults to ${String(character)}.`
  const given = armDefault === null ? {} : { default: armDefault as JsonSchemaProperty['default'] }
  return { ...schema, ...given, description: `${schema.description}${own}` }
}

/** The schema of each field of the arm camera, by name. */
type FieldSchemas = {
  // Over the settings' own keys, never a `Record` of them: each keeps its comment there.
  readonly [K in keyof ArmCameraSettings]-?: ObjectFieldSchema
}

/** The arm camera's fields, by name (`ArmCameraSettings`). */
export const ARM_CAMERA_SCHEMA: FieldSchemas = /* @__PURE__ */ (() =>
  Object.fromEntries(
    (Object.keys(ARM_CAMERA_DEFAULTS) as Field[]).map((name) => [name, field(name)]),
  ) as FieldSchemas)()
