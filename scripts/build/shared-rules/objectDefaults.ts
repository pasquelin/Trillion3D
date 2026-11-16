// The defaults of the fields a form draws of the engine's objects (`../generate-shared-rules.ts`),
// held as Unreal's class default objects hold them: each kind made fresh by the engine's own code
// (`objectMakers.ts`) — every member of `material` that makes a material, every member of `light`,
// a camera of each projection, a mesh of each primitive, a spline mesh of a box, a sound, an audio
// volume, a listener, a world's clock, a body of `{}`, the physics world's state of `{}` and a fresh world's running
// physics (its fields by name, `PhysicsFields`), the sound settings as the audio reads `{}`, a
// character's body, head and arm as its controller is made, an avatar's arm camera at Unreal's
// defaults, each effect pass of no option —, and
// each field the declarations draw (`../../sdkApi/object-fields.ts`) read off it, printed into the LLM kit's
// table (`packages/sdk-core/src/llm/objectDefaultsSchema.ts`) with each field's schema read from its
// declaration (`objectFieldSchemas.ts`) — a material's parameters' too, the fields `fields()` reads
// and writes by name (`fieldTables.ts`). No value is written twice: a default changed in its constructor is a
// table printed from an older source, which the check of the printed files and the table's test
// (`../../sdkApi/object-defaults.test.ts`) refuse.
import { MATERIAL_BOOKKEEPING } from '../../../packages/sdk-core/src/world/material/material.ts'
import { Color } from '../../../packages/sdk-core/src/world/math/color.ts'
import { isRecord } from '../../../packages/sdk-core/src/contracts/nameMatch.ts'
import type {
  JsonValue,
  ObjectDefault,
  ObjectDefaultsSchema,
  ObjectFieldSchema,
} from '../../../packages/sdk-core/src/llm/types.ts'
import {
  MATERIAL_PARAMETERS,
  OBJECT_DECLARATIONS,
  objectFields,
  type DrawnField,
  type ObjectType,
} from '../../sdkApi/object-fields.ts'
import { materialDrawn } from './fieldTables.ts'
import { mergedRules } from '../../../packages/sdk-core/src/world/fields/fieldRanges.ts'
import type { SettingRule } from '../../../packages/sdk-core/src/contracts/settingRules.ts'
import { fieldSchema } from './objectFieldSchemas.ts'
import { MAKERS, type Maker } from './objectMakers.ts'
import { header } from './statements.ts'
import { appendAll } from '../../../packages/math/src/sequence/lists.ts'

/** Significant digits a colour's channel is printed with: past a float's on the device (about
 *  seven), short of the last ones a decode from sRGB leaves to the engine's `Math.pow` — Node 22
 *  and Node 26 differ there by two units in the last place (0.0116122451797438{87,85}) —, so the
 *  table reads alike whatever engine printed or checks it. */
const CHANNEL_DIGITS = 12

/** A colour's channel as the table prints it (`CHANNEL_DIGITS`). */
export const printedChannel = (channel: number) => Number(channel.toPrecision(CHANNEL_DIGITS))

/** `value` as JSON, `where` naming it: a colour its linear `[r, g, b]` (`printedChannel`), a list
 *  of numbers as it stands, a set of switches or of named numbers a plain copy of it, unset `null`. */
function json(value: unknown, where: string): JsonValue {
  if (value === undefined || value === null) return null
  if (value instanceof Color) return [value.r, value.g, value.b].map(printedChannel)
  if (Array.isArray(value) && value.every(Number.isFinite)) return [...(value as number[])]
  if (isRecord(value) && Object.values(value).every((one) => typeof one === 'boolean'))
    return { ...(value as Record<string, boolean>) }
  if (isRecord(value) && Object.values(value).every(Number.isFinite))
    return { ...(value as Record<string, number>) }
  if (typeof value === 'boolean' || typeof value === 'string') return value
  if (typeof value === 'number' && Number.isFinite(value)) return value
  throw new Error(`${where} holds ${String(value)}, which no JSON default writes`)
}

/** Whether two rows say the same but for their kind. */
export const sameRow = (a: ObjectDefault, b: ObjectDefault) =>
  JSON.stringify({ ...a, kind: undefined }) === JSON.stringify({ ...b, kind: undefined })

/** The row of `field` of `type`, of `kind` where it is not the plain one. */
function row(
  type: ObjectType,
  maker: Maker,
  object: object,
  field: string,
  kind?: string,
): ObjectDefault {
  const value = maker.read ? maker.read(object, field) : (object as Record<string, unknown>)[field]
  const rule = ruleOf(maker.rules, field)
  const format =
    value instanceof Color ? (rule?.kind === 'vector' && rule.format) || 'color' : undefined
  const where = `${type}${kind ? ` of kind ${kind}` : ''}.${field}`
  const fallback = json(value, where)
  const resolved = fallback === null ? maker.resolve?.(object, field) : undefined
  return {
    type,
    ...(kind === undefined ? {} : { kind }),
    field,
    default: fallback,
    ...(resolved === undefined ? {} : { resolved: json(resolved, `${where} resolved`) }),
    ...(format ? { format } : {}),
  }
}

/** Each maker's list of rule tables merged (`mergedRules`), once. */
const MERGED = new WeakMap<object, Readonly<Record<string, SettingRule>>>()

/** The rule of `field` among `tables`, where one declares it: the first table's that holds it, as a
 *  write by name reads it (`mergedRules`). */
function ruleOf(tables: Maker['rules'], field: string) {
  if (!tables) return undefined
  let merged = MERGED.get(tables)
  if (!merged) MERGED.set(tables, (merged = mergedRules(tables)))
  return merged[field]
}

/** The schema of each field of `drawn`, by name. */
const schemasOf = (maker: Maker, drawn: readonly DrawnField[]) =>
  Object.fromEntries(
    drawn.map((field): [string, ObjectFieldSchema] => [
      field.name,
      fieldSchema(
        field,
        ruleOf(maker.rules, field.name),
        ruleOf(maker.ranges, field.name),
        maker.members?.[field.name],
      ),
    ]),
  )

/** The table: each type's kinds, the defaults of the fields its declarations draw, and their
 *  schema — what each kind reads is printed apart (`materialReads.ts`) and joined to it by name. */
export function objectDefaults(): Omit<ObjectDefaultsSchema, 'reads'> {
  const declared = objectFields()
  // Keyed by the declarations' types and returned as the LLM kit's (`ObjectDefaultsType`), whose rows
  // name them too (`row`): a type one names and not the other fails to compile.
  const types = {} as Record<ObjectType, { plain: string | null; kinds: string[] }>
  const fields = {} as Record<ObjectType, Record<string, ObjectFieldSchema>>
  const defaults: ObjectDefault[] = []
  for (const type of Object.keys(MAKERS) as ObjectType[]) {
    const maker = MAKERS[type]
    // A material's every parameter after its own fields, as a write by name takes them.
    fields[type] = schemasOf(
      maker,
      type === 'Material' ? materialDrawn(declared[type]) : declared[type],
    )
    const names = declared[type]
      .map(({ name }) => name)
      .filter((name) => type !== 'Material' || !MATERIAL_BOOKKEEPING.has(name))
    const kinds = maker.kinds()
    types[type] = { plain: maker.plain, kinds }
    const plain = maker.make(maker.plain)
    const plainRows = names.map((field) => row(type, maker, plain.object, field))
    appendAll(defaults, plainRows)
    for (const kind of kinds.filter((kind) => kind !== maker.plain)) {
      const fresh = maker.make(kind)
      for (const [at, field] of names.entries()) {
        const own = row(type, maker, fresh.object, field, kind)
        if (!sameRow(own, plainRows[at]!)) defaults.push(own)
      }
      for (const field of maker.extras?.(fresh.object, plain.object) ?? [])
        defaults.push(row(type, maker, fresh.object, field, kind))
      fresh.release()
    }
    plain.release()
  }
  return { types, defaults, fields }
}

/** The module of the table, the LLM kit's `OBJECT_DEFAULTS_SCHEMA`. */
export function objectDefaultsTs() {
  const { types, defaults, fields } = objectDefaults()
  // One row a line, one field a line, which a reader scans and a diff names.
  const rows = defaults.map((row) => `    ${JSON.stringify(row)},`).join('\n')
  const schemas = Object.entries(fields)
    .map(([type, own]) => {
      const lines = Object.entries(own).map(
        ([name, schema]) => `      ${name}: ${JSON.stringify(schema)},`,
      )
      return `    ${type}: {\n${lines.join('\n')}\n    },`
    })
    .join('\n')
  const table = `{\n  types: ${JSON.stringify(types)},\n  defaults: [\n${rows}\n  ],\n  fields: {\n${schemas}\n  },\n  reads: { Material: MATERIAL_READS },\n}`
  return `${header(
    [
      ...new Set(Object.values(OBJECT_DECLARATIONS)),
      MATERIAL_PARAMETERS.file,
      'scripts/build/shared-rules/objectDefaults.ts',
      'scripts/build/shared-rules/objectFieldSchemas.ts',
      'scripts/build/shared-rules/objectMakers.ts',
    ],
    '//',
  )}
import type { ObjectDefaultsSchema } from './types.ts'
import { MATERIAL_READS } from './materialReads.ts'

// A printed table: a light and a mesh each list a node's fields, rows of their own read off one
// declaration, never code copied.
// jscpd:ignore-start
/**
 * The default and the schema of every field a form draws of the engine's objects — a material, a
 * light, a camera, a mesh, a spline mesh, a physics body's options, the physics world's, the running
 * physics' fields by name (\`PhysicsFields\`, \`Fields.physics\`: the options read once are not),
 * a sound and its settings, an audio volume, the listener, a sound class's mix, the world's clock
 * (\`world.clock\`), a character's body,
 * head and arm camera (\`world.controls\` of kind \`character\`), a possessed avatar's arm camera
 * (\`Avatar.arm\`), each effect pass
 * (\`world.effects\`) —, per kind: what a fresh object of each kind holds, as Unreal's class default
 * objects hold it, read off the objects the engine's own factories make (\`material[kind]()\`,
 * \`light[kind]()\`, a mesh of each primitive, \`effect[pass]()\`). A row without
 * a kind is the plain kind's (\`types\`), every kind's but where a row of that kind says otherwise;
 * a kind's own parameters (a physical material's \`ior\`) are rows of that kind alone. A colour is
 * its linear \`[r, g, b]\` (\`format\`); \`null\` is a field the fresh object leaves unset, whose
 * value the engine derives as its description says, and \`resolved\` is that value where the fresh
 * object alone determines it, read off the function the engine resolves it with. \`fields\` gives
 * each field's kind, names, bounds and meaning, read from its declaration as Unreal's reflection
 * reads a property's: what the fields by name read and write, loaded once (\`await fields()\`),
 * then at the call (\`set(target, name, value)\`, \`get(target, name)\`), the last write winning.
 * \`reads\` gives what each kind of material reads of those fields and of its maps
 * (\`MATERIAL_READS\`).
 */
export const OBJECT_DEFAULTS_SCHEMA: ObjectDefaultsSchema = ${table}
// jscpd:ignore-end
`
}
