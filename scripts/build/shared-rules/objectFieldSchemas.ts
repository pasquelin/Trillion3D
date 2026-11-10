// The schema of each field a form draws of the engine's objects (`OBJECT_DEFAULTS_SCHEMA.fields`,
// `objectDefaults.ts`), as Unreal's reflection describes a property: its kind read from its
// declaration (`../../sdkApi/object-fields.ts`) — a colour three linear channels, a switch, a number,
// a word and the names it takes, a fixed list of numbers —, whether the object may leave it unset, whether it is only read,
// its meaning, and the bounds of the rule the object's own code holds it to where it has one
// (`Maker.ranges`).
import type { SettingRule } from '../../../packages/sdk-core/src/contracts/settingRules.ts'
import type {
  JsonSchemaProperty,
  ObjectFieldSchema,
} from '../../../packages/sdk-core/src/llm/types.ts'
import type { DrawnField } from '../../sdkApi/object-fields.ts'

/** One channel of a colour: linear, from 0. */
const CHANNEL: JsonSchemaProperty = { type: 'number', minimum: 0, description: 'A linear channel.' }
/** One number of a fixed list of them. */
const ITEM: JsonSchemaProperty = { type: 'number', description: 'One of its numbers.' }

/** The bounds `rule` holds a number to, as the runtime takes it (`settingFits`): a range's start
 *  included, excluded for an `above` rule, and no bound where the range has none. */
function bounds(rule: SettingRule | undefined): Partial<JsonSchemaProperty> {
  if (!rule || (rule.kind !== 'int' && rule.kind !== 'float')) return {}
  const [low, high] = rule.range
  return {
    ...(rule.kind === 'int' ? { type: 'integer' } : {}),
    ...(low <= -Number.MAX_VALUE ? {} : rule.above ? { exclusiveMinimum: low } : { minimum: low }),
    ...(high < Number.MAX_SAFE_INTEGER ? { maximum: high } : {}),
  }
}

/** The schema of `field`: its kind, a colour's `format` its rule's (`'color'` where it has none),
 *  bounded by `range` where it has one. */
export function fieldSchema(
  field: DrawnField,
  rule?: SettingRule,
  range?: SettingRule,
): ObjectFieldSchema {
  const format = (rule?.kind === 'vector' && rule.format) || 'color'
  const kind: Omit<JsonSchemaProperty, 'description'> =
    field.kind === 'color'
      ? { type: 'array', items: CHANNEL, minItems: 3, maxItems: 3, format }
      : field.kind === 'numbers'
        ? { type: 'array', items: ITEM, minItems: field.length, maxItems: field.length }
        : field.choices
          ? { type: 'string', enum: field.choices }
          : { type: field.kind }
  return {
    ...kind,
    ...bounds(range),
    ...(field.optional ? { nullable: true } : {}),
    ...(field.readOnly ? { readOnly: true } : {}),
    description: field.description,
  }
}
