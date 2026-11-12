// The fields an object takes by name (`Fields.set` and `Fields.get`), as
// Unreal's header tool writes a class's reflection from its declarations: each written field a form
// draws, read from the declarations (`../../sdkApi/object-fields.ts`) with its kind — a colour, a
// switch, a number, a word, the names it takes, so many numbers or a set's switches — and whether
// the object may leave it unset, and the object a word names that its member takes too; a
// material's are its own then its kinds' parameters (`MaterialParameters`: a physical one's `ior`),
// an effect pass's its members'. Printed into `packages/sdk-core/src/world/fields/fieldTables.ts`,
// the table a value is checked by (`fieldCheck.ts`) — given to a maker, in the CDN core, or written
// by name — and the fields family refuses a name by. The LLM kit's schema of the objects' fields
// (`objectDefaults.ts`) is read the same way, and its test holds the two to one another.
import { MATERIAL_BOOKKEEPING } from '../../../packages/sdk-core/src/world/material/material.ts'
import {
  FIELD_RANGES,
  mergedRules,
} from '../../../packages/sdk-core/src/world/fields/fieldRanges.ts'
import type { SettingRule } from '../../../packages/sdk-core/src/contracts/settingRules.ts'
import {
  MATERIAL_PARAMETERS,
  OBJECT_DECLARATIONS,
  materialParameterFields,
  objectFields,
  tableKind,
  type DrawnField,
} from '../../sdkApi/object-fields.ts'
import { WORLD_OPTION_PLACES } from '../../../packages/sdk-core/src/llm/worldOptionPlaces.ts'
import { header } from './statements.ts'

/** The types whose fields are taken by name, as their declarations name them: a material, a light,
 *  a mesh and each effect pass (`world.effects`). */
export const NAMED_TYPES = [
  'Material',
  'Light',
  'Mesh',
  'Bloom',
  'DepthOfField',
  'MotionBlur',
  'Outline',
] as const
/** A type whose fields are taken by name. */
export type NamedType = (typeof NAMED_TYPES)[number]

/** The material's fields a form draws (`declared`, its own): its own but its bookkeeping, then
 *  its every parameter, each once. */
export function materialDrawn(declared = objectFields().Material): DrawnField[] {
  const own = declared.filter(({ name }) => !MATERIAL_BOOKKEEPING.has(name))
  const named = new Set(own.map(({ name }) => name))
  return [...own, ...materialParameterFields().filter(({ name }) => !named.has(name))]
}

/** Whether `rule` takes a switch beside its values: a level's (`'off'` its first name, `true` its
 *  default level, `false` `'off'`) or a distance's (`true` its default, `false` none). */
const takesSwitch = (rule: SettingRule) =>
  (rule.kind === 'choice' && rule.choices[0] === 'off') ||
  (rule.kind === 'float' && rule.distance === true)

/** The fields of `type` taken by name: those a form draws and a page writes, never one only read,
 *  each that takes a switch beside its value, as the rule a write is held to reads one, so marked
 *  (`switchOr`). */
export function namedFields(type: NamedType): DrawnField[] {
  const drawn = type === 'Material' ? materialDrawn() : objectFields()[type]
  const rules = mergedRules(FIELD_RANGES[type])
  return drawn
    .filter(({ readOnly }) => !readOnly)
    .map((field) => {
      const rule = rules[field.name]
      return rule && takesSwitch(rule) ? { ...field, switchOr: true } : field
    })
}

/** One type's table: each field's kind, the names a word takes or a list's length, a line each. */
const table = (fields: readonly DrawnField[]) =>
  fields.map((field) => `    ${field.name}: ${JSON.stringify(tableKind(field))},`)

/** The world options read once, when the world is made (`WORLD_OPTION_PLACES`): what
 *  `Fields.settings` refuses by name. */
const readOnceOptions = () =>
  Object.entries(WORLD_OPTION_PLACES)
    .filter(([, place]) => 'readOnce' in place)
    .map(([option]) => option)

/** The world options a world member writes live beside the families (`WORLD_OPTION_PLACES`' `member`),
 *  by the member's path: what `Fields.settings` refuses by name, naming it. */
const memberOptions = () =>
  Object.fromEntries(
    Object.entries(WORLD_OPTION_PLACES).flatMap(([option, place]) =>
      'member' in place ? [[option, place.member]] : [],
    ),
  )

/** The module of the tables: each type's fields with their kinds, then those it may leave unset:
 *  what the one check of a value reads, in the CDN core. */
export function fieldTablesTs() {
  const fields = Object.fromEntries(NAMED_TYPES.map((type) => [type, namedFields(type)]))
  const kinds = NAMED_TYPES.map((type) => `  ${type}: {\n${table(fields[type]!).join('\n')}\n  },`)
  const unset = NAMED_TYPES.map(
    (type) =>
      `  ${type}: ${JSON.stringify(fields[type]!.filter(({ optional }) => optional).map(({ name }) => name))},`,
  )
  return `${header(
    [
      ...NAMED_TYPES.map((type) => OBJECT_DECLARATIONS[type]),
      MATERIAL_PARAMETERS.file,
      'scripts/build/shared-rules/fieldTables.ts',
    ],
    '//',
  )}

// A printed table: a light and a mesh each list a node's fields, rows of their own read off one
// declaration, never code copied.
// jscpd:ignore-start
/**
 * The fields each type takes by name (\`Fields.set\` and \`Fields.get\`) — a material, a light, a
 * mesh, an effect pass —, read from its declarations: each its kind — \`'color'\`, \`'boolean'\`,
 * \`'number'\`, \`'string'\` —, the names a word takes, \`{ numbers }\`, a list of so many
 * numbers, \`{ switches }\`, an object of those switches, each true or false, \`{ brand }\`, a
 * word or the object of that brand its setter takes too (a light profile read), or
 * \`{ switchOr }\`, a value or a switch its rule reads (\`true\` its default, \`false\` none); a
 * material's own, then its kinds' parameters. The LLM kit publishes the same fields
 * (\`OBJECT_DEFAULTS_SCHEMA.fields\`). The one check of a value (\`fieldCheck.ts\`) reads it,
 * whether a maker is given it (\`light.spot({ ... })\`) or it is written by name (\`Fields.set\`).
 */
export const FIELD_KINDS = {
${kinds.join('\n')}
} as const
// jscpd:ignore-end

/** The fields each type may leave unset, which \`set(target, name, null)\` unsets: the engine then
 *  works out their value as each one's description says. */
export const UNSET_FIELDS = {
${unset.join('\n')}
} as const
`
}

/** The module of the world options \`Fields.settings\` refuses by name — those read once, those a
 *  world member writes —, of its own: the fields family's alone, never in the CDN core with the
 *  tables of the objects' fields. */
export function worldOptionTablesTs() {
  return `${header(
    ['packages/sdk-core/src/llm/worldOptionPlaces.ts', 'scripts/build/shared-rules/fieldTables.ts'],
    '//',
  )}

/** The world options read once, when the world is made (\`WORLD_OPTION_PLACES\`' \`readOnce\`):
 *  \`createWorld\`'s, which \`Fields.settings\` refuses by name on a live world. */
export const WORLD_READ_ONCE = ${JSON.stringify(readOnceOptions())} as const

/** The world options a world member writes live beside the families, by the member's path
 *  (\`WORLD_OPTION_PLACES\`' \`member\`): a pool's size, \`world.budget\`'s, which \`Fields.settings\`
 *  refuses by name, naming the member. */
export const WORLD_OPTION_MEMBERS = ${JSON.stringify(memberOptions())} as const
`
}
