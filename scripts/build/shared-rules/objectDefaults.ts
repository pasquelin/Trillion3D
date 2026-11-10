// The defaults of the fields a form draws of the engine's objects (`../generate-shared-rules.ts`),
// held as Unreal's class default objects hold them: each kind made fresh by the engine's own code
// (`objectMakers.ts`) — every member of `material` that makes a material, every member of `light`,
// a camera of each projection, a mesh of each primitive, a spline mesh of a box, a sound, an audio
// volume, a listener, a body of `{}`, the physics world's state of `{}`, the sound settings as the
// audio reads `{}` — and each field the declarations draw (`../../sdkApi/object-fields.ts`) read
// off it, printed into the LLM kit's table
// (`packages/sdk-core/src/llm/objectDefaultsSchema.ts`). No value is written twice: a default
// changed in its constructor is a table printed from an older source, which the check of the
// printed files and the table's test (`../../sdkApi/object-defaults.test.ts`) refuse.
import { MATERIAL_BOOKKEEPING } from '../../../packages/sdk-core/src/world/material/material.ts'
import { Color } from '../../../packages/sdk-core/src/world/math/color.ts'
import type {
  JsonValue,
  ObjectDefault,
  ObjectDefaultsSchema,
} from '../../../packages/sdk-core/src/llm/types.ts'
import { OBJECT_DECLARATIONS, objectFields, type ObjectType } from '../../sdkApi/object-fields.ts'
import { MAKERS, type Maker } from './objectMakers.ts'
import { header } from './statements.ts'
import { appendAll } from '../../../packages/math/src/sequence/lists.ts'

/** `value` as JSON, `where` naming it: a colour its linear `[r, g, b]`, unset `null`. */
function json(value: unknown, where: string): JsonValue {
  if (value === undefined || value === null) return null
  if (value instanceof Color) return value.toArray() as [number, number, number]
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
  const rule = maker.rules?.find((rules) => rules[field])?.[field]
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

/** The table: each type's kinds, and the defaults of the fields its declarations draw. */
export function objectDefaults(): ObjectDefaultsSchema {
  const fields = objectFields()
  const types = {} as Record<ObjectType, { plain: string | null; kinds: string[] }>
  const defaults: ObjectDefault[] = []
  for (const type of Object.keys(MAKERS) as ObjectType[]) {
    const maker = MAKERS[type]
    const names = fields[type]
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
  return { types, defaults }
}

/** The module of the table, the LLM kit's `OBJECT_DEFAULTS_SCHEMA`. */
export function objectDefaultsTs() {
  const { types, defaults } = objectDefaults()
  // One row a line, which a reader scans and a diff names.
  const rows = defaults.map((row) => `    ${JSON.stringify(row)},`).join('\n')
  const table = `{\n  types: ${JSON.stringify(types)},\n  defaults: [\n${rows}\n  ],\n}`
  return `${header(
    [
      ...new Set(Object.values(OBJECT_DECLARATIONS)),
      'scripts/build/shared-rules/objectDefaults.ts',
      'scripts/build/shared-rules/objectMakers.ts',
    ],
    '//',
  )}
import type { ObjectDefaultsSchema } from './types.ts'

/**
 * The default of every field a form draws of the engine's objects — a material, a light, a camera,
 * a mesh, a spline mesh, a physics body's options, the physics world's, a sound and its settings,
 * an audio volume, the listener and a sound class's mix —, per kind: what a fresh object of each kind
 * holds, as Unreal's class default objects hold it, read off the objects the engine's own
 * factories make (\`material[kind]()\`, \`light[kind]()\`, a mesh of each primitive). A row without
 * a kind is the plain kind's (\`types\`), every kind's but where a row of that kind says otherwise;
 * a kind's own parameters (a physical material's \`ior\`) are rows of that kind alone. A colour is
 * its linear \`[r, g, b]\` (\`format\`); \`null\` is a field the fresh object leaves unset, whose
 * value the engine derives as its description says, and \`resolved\` is that value where the fresh
 * object alone determines it, read off the function the engine resolves it with.
 */
export const OBJECT_DEFAULTS_SCHEMA: ObjectDefaultsSchema = ${table}
`
}
