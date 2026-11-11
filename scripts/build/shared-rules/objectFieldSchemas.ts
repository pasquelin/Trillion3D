// The schema of each field a form draws of the engine's objects (`OBJECT_DEFAULTS_SCHEMA.fields`,
// `objectDefaults.ts`), as Unreal's reflection describes a property: its kind read from its
// declaration (`../../sdkApi/object-fields.ts`) — a colour three linear channels, a switch, a number,
// a word and the names it takes, a fixed list of numbers, a set of named switches —, whether the
// object may leave it unset, whether it is only read, its meaning, and the bounds of the rule the
// object's own code holds it to where it has one (`Maker.ranges`): a number's, or each of a list's.
import type { SettingRule } from '../../../packages/sdk-core/src/contracts/settingRules.ts'
import { num, numberTuple, ruleBounds } from '../../../packages/sdk-core/src/llm/schemaParts.ts'
import type {
  JsonSchemaProperty,
  ObjectFieldSchema,
} from '../../../packages/sdk-core/src/llm/types.ts'
import type { DrawnField } from '../../sdkApi/object-fields.ts'

/** One channel of a colour: linear, from 0. */
const CHANNEL = num('A linear channel.', 0)
/** One number of a fixed list of them. */
const ITEM = num('One of its numbers.')
/** The switches of `field`, a set of them, each its meaning and the default its declaration
 *  writes (`@defaultValue`), as a form draws each box. */
function switchesOf(field: DrawnField): Record<string, JsonSchemaProperty> {
  const defaults: Record<string, unknown> = JSON.parse(field.defaultText || '{}')
  return Object.fromEntries(
    field.switches!.map(({ name, description }) => {
      const value = defaults[name]
      return [
        name,
        { type: 'boolean', ...(typeof value === 'boolean' && { default: value }), description },
      ]
    }),
  )
}

/** One number of a list whose rule is `rule`: bounded as each of its numbers is, where the rule
 *  bounds them (`vectorSetting` of a `range`). */
const itemOf = (rule: SettingRule | undefined): JsonSchemaProperty =>
  rule?.kind === 'vector' && rule.range
    ? {
        ...ITEM,
        ...ruleBounds({ kind: 'float', field: rule.field, default: 0, range: rule.range }),
      }
    : ITEM

/** The bounds `rule` holds a number to (`ruleBounds`), an integer's type with them; none for a rule
 *  of no number. */
const bounds = (rule: SettingRule | undefined): Partial<JsonSchemaProperty> =>
  rule?.kind === 'int' || rule?.kind === 'float'
    ? { ...(rule.kind === 'int' ? { type: 'integer' } : {}), ...ruleBounds(rule) }
    : {}

/** What `field` is counted in: its rule's unit (`range`), or its declaration's (`@unit`); both
 *  refused, a unit declared twice. */
function unitOf(field: DrawnField, range: SettingRule | undefined) {
  const ruled = range && 'unit' in range ? range.unit : undefined
  if (ruled && field.unit)
    throw new Error(`${field.name}: its unit is its rule's (${ruled}), not its @unit tag's too`)
  const unit = ruled ?? field.unit
  return unit ? { unit } : {}
}

/** The schema of `field`: its kind, a colour's `format` its rule's (`'color'` where it has none),
 *  bounded by `range` where it has one, and its unit (`unitOf`). */
export function fieldSchema(
  field: DrawnField,
  rule?: SettingRule,
  range?: SettingRule,
): ObjectFieldSchema {
  const format = (rule?.kind === 'vector' && rule.format) || 'color'
  const { description } = field
  const kind: JsonSchemaProperty =
    field.kind === 'color'
      ? { ...numberTuple(3, CHANNEL, description), format }
      : field.kind === 'numbers'
        ? numberTuple(field.length!, itemOf(range), description) // a list's kind names its length
        : field.kind === 'switches'
          ? {
              type: 'object',
              properties: switchesOf(field),
              required: field.switches!.map(({ name }) => name),
              additionalProperties: false,
              description,
            }
          : field.choices
            ? { type: 'string', enum: field.choices, description }
            : { type: field.kind, description }
  return {
    ...kind,
    ...bounds(range),
    ...unitOf(field, range),
    ...(field.optional ? { nullable: true } : {}),
    ...(field.readOnly ? { readOnly: true } : {}),
  }
}
