// The schema of each field a form draws of the engine's objects (`OBJECT_DEFAULTS_SCHEMA.fields`,
// `objectDefaults.ts`): its kind read from its
// declaration (`../../sdkApi/object-fields.ts`) — a colour three linear channels, a switch, a number,
// a word and the names it takes, a fixed list of numbers, a set of named switches —, whether the
// object may leave it unset, whether it is only read, its meaning, and the bounds of the rule the
// object's own code holds it to where it has one (`Maker.ranges`): a number's, or each of a list's.
import type { SettingRule } from '../../../packages/sdk-core/src/contracts/settingRules.ts'
import {
  num,
  numberTuple,
  ruleBounds,
  wordsOrNumber,
} from '../../../packages/sdk-core/src/llm/schemaParts.ts'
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

/** The named numbers of `field`, a set of them (`DrawnField.members`), each its meaning, unit, the
 *  bounds of its rule among `rules` (an integer's type with them) and the default its declaration
 *  writes (`@defaultValue`), as a form draws each box of a struct; a member no rule bounds is
 *  refused by name. */
function membersOf(
  field: DrawnField,
  rules: Readonly<Record<string, SettingRule>> = {},
): Record<string, JsonSchemaProperty> {
  const defaults: Record<string, unknown> = JSON.parse(field.defaultText || '{}')
  return Object.fromEntries(
    field.members!.map(({ name, description, unit }) => {
      const rule = rules[name]
      if (!rule) throw new Error(`${field.name}.${name}: no rule bounds it`)
      const value = defaults[name]
      return [
        name,
        {
          type: 'number',
          ...bounds(rule),
          ...(typeof value === 'number' && { default: value }),
          ...(unit && { unit }),
          description,
        },
      ]
    }),
  )
}

/** The bounds `rule` holds a number to (`ruleBounds`), an integer's type with them; none for a rule
 *  of no number. */
const bounds = (rule: SettingRule | undefined): Partial<JsonSchemaProperty> =>
  rule?.kind === 'int' || rule?.kind === 'float'
    ? { ...(rule.kind === 'int' ? { type: 'integer' } : {}), ...ruleBounds(rule) }
    : {}

/** The schema of `field`: its kind, a colour's `format` its rule's (`'color'` where it has none),
 *  bounded by `range` where it has one — a set of named numbers each by its rule among `members` —,
 *  and the unit its declaration's `@unit` tag names: the rule tables the engine checks a value by
 *  carry none, so the CDN core never holds them. */
export function fieldSchema(
  field: DrawnField,
  rule?: SettingRule,
  range?: SettingRule,
  members?: Readonly<Record<string, SettingRule>>,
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
          : field.kind === 'members'
            ? {
                type: 'object',
                properties: membersOf(field, members),
                additionalProperties: false,
                description,
              }
            : field.choices
              ? { type: 'string', enum: field.choices, description }
              : { type: field.kind, description }
  // A number that takes words too (a load priority): either, as the runtime takes it.
  const worded = wordsOrNumber(range)
  if (worded) {
    const { type: _number, ...described } = kind
    return {
      ...described,
      ...worded,
      ...(field.optional ? { nullable: true } : {}),
      ...(field.readOnly ? { readOnly: true } : {}),
    }
  }
  return {
    ...kind,
    ...bounds(range),
    ...(field.unit ? { unit: field.unit } : {}),
    ...(field.optional ? { nullable: true } : {}),
    ...(field.readOnly ? { readOnly: true } : {}),
  }
}
