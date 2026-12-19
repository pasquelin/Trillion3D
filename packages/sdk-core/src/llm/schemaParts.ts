/**
 * The pieces the compile options' schema (`compilerOptionsSchema.ts`) builds its properties from,
 * each a plain object of the one key order the schema is published in (type, minimum, maximum,
 * description).
 */
import { settingTakes, type SettingRule } from '../contracts/settingRules.ts'
import type { JsonSchemaProperty } from './types.ts'
import type { UnitTable } from './fieldUnits.ts'

/** A switch. */
export const flag = (description: string): JsonSchemaProperty => ({ type: 'boolean', description })

/** A number of `type`, from `minimum` and up to `maximum` when it has them. */
const bounded = (
  type: 'number' | 'integer',
  description: string,
  minimum?: number,
  maximum?: number,
): JsonSchemaProperty => ({
  type,
  ...(minimum === undefined ? {} : { minimum }),
  ...(maximum === undefined ? {} : { maximum }),
  description,
})

/** A number, from `minimum` and up to `maximum` when it has them. */
export const num = (description: string, minimum?: number, maximum?: number) =>
  bounded('number', description, minimum, maximum)

/** A whole number, from `minimum` and up to `maximum` when it has them. */
export const int = (description: string, minimum?: number, maximum?: number) =>
  bounded('integer', description, minimum, maximum)

/** `length` numbers, each `item`, `description` saying what they mean: a vector, a colour, a
 *  quaternion. */
export const numberTuple = (
  length: number,
  item: JsonSchemaProperty,
  description: string,
): JsonSchemaProperty => ({
  type: 'array',
  items: item,
  minItems: length,
  maxItems: length,
  description,
})

/** The schema of a number rule that takes words too (`prioritySetting`, a load priority's
 *  `critical`): one of its words, or a number in its range — what a caller may write either way;
 *  none for a rule of no words. */
export function wordsOrNumber(
  rule: SettingRule | undefined,
): Pick<JsonSchemaProperty, 'anyOf'> | undefined {
  if (rule?.kind !== 'int' || !rule.words) return undefined
  return {
    // The number first: a form that draws the first plain kind draws the scale's number.
    anyOf: [
      { type: 'integer', ...ruleBounds(rule) },
      { type: 'string', enum: Object.keys(rule.words) },
    ],
  }
}

/** The bounds a number `rule` holds a value to, as the runtime takes it (`settingFits`): its range's
 *  start included — excluded for an `above` rule —, its end included — excluded where the rule
 *  takes it out (`excluding`) —, and no bound where the range has none (`ANY_NUMBER`). */
export function ruleBounds(
  rule: Extract<SettingRule, { kind: 'int' | 'float' }>,
): Partial<JsonSchemaProperty> {
  const [low, high] = rule.range
  return {
    ...(low <= -Number.MAX_VALUE ? {} : rule.above ? { exclusiveMinimum: low } : { minimum: low }),
    ...(high >= Number.MAX_SAFE_INTEGER
      ? {}
      : rule.excluding === high
        ? { exclusiveMaximum: high }
        : { maximum: high }),
  }
}

/** The choice `rule` as a property: its names, and for a level rule — its first name `'off'` — a switch too,
 *  `true` its default level, `false` off (`resolveSetting`), as the temporal anti-aliasing's level takes them. */
export const choiceSchema = (
  rule: Extract<SettingRule, { kind: 'choice' }>,
  description: string,
): JsonSchemaProperty =>
  rule.choices[0] === 'off'
    ? {
        anyOf: [
          { type: 'string', enum: [...rule.choices], description: 'A level.' },
          { type: 'boolean', description: `true ${rule.default}, false off.` },
        ],
        description,
      }
    : { type: 'string', enum: [...rule.choices], description }

/** What a vector rule's numbers are, in a tool's words (`SettingRule` `format`). */
const VECTOR_WORDS = {
  color: 'a linear RGB colour, ',
  'linear-rgb': 'three linear per-channel quantities, never a colour, ',
} as const

/** The setting `rule` (`SettingRule`, one without `above`) as a property: its kind, its range —
 *  the upper end left out where the rule has none, a vector's on each of its numbers —,
 *  `description` saying what it means, and a colour (`colourSetting`) or a linear quantity per
 *  channel (`linearRgbSetting`) what it is. No `default` key: the description names it. A tool's
 *  parameters stay plain JSON Schema, which a validator reads whole: no format of its own
 *  (`ruleFormats` marks those of a schema a form reads). */
export const ruleSchema = (rule: SettingRule, description: string): JsonSchemaProperty => {
  if (rule.kind === 'flag') return flag(description)
  if (rule.kind === 'choice') return choiceSchema(rule, description)
  if (rule.kind === 'text') return { type: 'string', description }
  if (rule.kind === 'vector') {
    const [low, high] = rule.range ?? []
    return numberTuple(
      rule.default.length,
      num(
        rule.format ? 'A linear channel.' : 'One component.',
        low !== undefined && low > -Number.MAX_VALUE ? low : undefined,
        high !== undefined && high < Number.MAX_SAFE_INTEGER ? high : undefined,
      ),
      `${description} Takes ${rule.format ? VECTOR_WORDS[rule.format] : ''}${settingTakes(rule)}.`,
    )
  }
  // A number that takes words too: either, as the runtime takes it.
  const worded = wordsOrNumber(rule)
  if (worded) return { ...worded, description }
  // No bound where the range has none (`ANY_NUMBER`), as `ruleBounds` reads it.
  const [minimum, maximum] = rule.range
  return bounded(
    rule.kind === 'int' ? 'integer' : 'number',
    description,
    minimum > -Number.MAX_VALUE ? minimum : undefined,
    maximum < Number.MAX_SAFE_INTEGER ? maximum : undefined,
  )
}

/** `properties`, the schema of the rules by field `rules`, each vector marked what it is: a colour
 *  (`colourSetting`) `format: 'color'`, what a form draws a colour picker for; a linear quantity
 *  per channel (`linearRgbSetting`) `format: 'linear-rgb'`, which a form draws as three numbers in
 *  their bounds and never as a picker. */
export function ruleFormats(
  rules: Readonly<Record<string, SettingRule>>,
  properties: Record<string, JsonSchemaProperty>,
) {
  for (const [field, rule] of Object.entries(rules))
    if (rule.kind === 'vector' && rule.format && properties[field])
      properties[field] = { ...properties[field], format: rule.format }
  return properties
}

/**
 *  `properties`, each field `units` names marked the unit it is counted in (`unit`), an object's
 *  fields by a table of their own: the schema a form reads, where a tool's parameters stay plain
 *  JSON Schema. A field the table names that `properties` lacks is
 *  refused by name, so a table cannot outlive its field. */
export function withUnits(
  properties: Readonly<Record<string, JsonSchemaProperty>>,
  units: UnitTable,
  at = '',
): Record<string, JsonSchemaProperty> {
  const marked = { ...properties }
  for (const [field, unit] of Object.entries(units)) {
    const property = marked[field]
    if (!property) throw new Error(`${at}${field}: no field to count in ${JSON.stringify(unit)}`)
    marked[field] =
      typeof unit === 'string'
        ? { ...property, unit }
        : { ...property, properties: withUnits(property.properties ?? {}, unit, `${at}${field}.`) }
  }
  return marked
}

/** A positive number: strictly above zero, as the compiler checks it. */
export const positive = (description: string): JsonSchemaProperty => ({
  type: 'number',
  description: `${description} Strictly positive.`,
})

/** A regular expression as the compiler reads it. */
const regex: JsonSchemaProperty = {
  type: 'object',
  description: 'A regular expression: its source, and its flags (i, m, s).',
  properties: {
    regex: { type: 'string', description: 'The source, as in /source/.' },
    flags: { type: 'string', description: 'The flags: i, m, s.' },
  },
  required: ['regex'],
}

/** A name to match: a string the exact name, `{ regex, flags }` a regular expression. */
const pattern = (what: string): JsonSchemaProperty => ({
  description: `${what}: a string is the exact name, { regex, flags } a regular expression.`,
  anyOf: [{ type: 'string', description: 'The exact name.' }, regex],
})

/** What a rule matches; every field named must match, and one naming none is refused. */
export const match: JsonSchemaProperty = /* @__PURE__ */ (() => ({
  type: 'object',
  description: 'What the rule matches on the glTF; every field named must match, at least one.',
  properties: {
    index: {
      type: 'integer',
      minimum: 0,
      description:
        "The node's rank in the scene the compile publishes, as the node list gives it (listNodes, --list-nodes): that node alone, named or not.",
    },
    node: pattern("The node's name"),
    mesh: pattern("Its mesh's name"),
    material: pattern("One of its primitives' material names"),
    extras: {
      type: 'object',
      description:
        "Values the node's extras must hold: { regex, flags } for a string, else the exact value.",
    },
  },
}))()

/** The objects a rule, a group or an option names: a node's exact name, a regular expression on
 *  it, or a match on what the glTF carries. */
export const nameOrMatch = (description: string): JsonSchemaProperty => ({
  description,
  anyOf: [{ type: 'string', description: "The node's exact name." }, regex, match],
})

/** A value that is one of `values`, or a switch: `named` says the first, `flagged` the second. */
export const choiceOrFlag = (
  description: string,
  values: readonly string[],
  named: string,
  flagged: string,
): JsonSchemaProperty => ({
  description,
  anyOf: [
    { type: 'string', enum: [...values], description: named },
    { type: 'boolean', description: flagged },
  ],
})

/** A switch, or an object of the `properties` it changes: `flagged` says the first, `named` the
 *  second. */
export const flagOrObject = (
  description: string,
  flagged: string,
  properties: Record<string, JsonSchemaProperty>,
  named = 'The settings.',
): JsonSchemaProperty => ({
  description,
  anyOf: [
    { type: 'boolean', description: flagged },
    { type: 'object', description: named, properties },
  ],
})

/** The fields of an option set for the whole scene and by object: its `settings`, and under
 *  `objects` the rules, in order, each `{ match, …settings }` setting them for `what` of the objects
 *  its match names (`meshBuild`, `objectSettings`). */
export const sceneAndRules = (
  settings: Record<string, JsonSchemaProperty>,
  objects: string,
  what: string,
): Record<string, JsonSchemaProperty> => ({
  ...settings,
  [objects]: {
    type: 'array',
    description: 'The rules by object, in order.',
    items: {
      type: 'object',
      description: `One rule: the objects it names and the settings it sets for ${what}.`,
      required: ['match'],
      properties: {
        match: nameOrMatch("The node's exact name, { regex, flags } on it, or a match object."),
        ...settings,
      },
    },
  },
})

/** What the quality levels `levels` (a preset table of the runtime, by level) write of `field`, as
 *  the sentence's list — `value at 'level'`, in the table's order —, so the text cannot drift from
 *  the table the runtime reads; a level that writes none leaves the field at its default and is
 *  left out. */
export const presetWritten = (levels: Readonly<Record<string, object>>, field: string) =>
  Object.entries(levels)
    .flatMap(([level, values]) =>
      field in values
        ? [`${String((values as Record<string, unknown>)[field])} at '${level}'`]
        : [],
    )
    .join(', ')

/** The sentence a setting's meaning ends with: what the quality levels `levels` write of `field`
 *  (`presetWritten`). */
export const presetSentence = (levels: Readonly<Record<string, object>>, field: string) =>
  `The quality levels write ${presetWritten(levels, field)}.`
