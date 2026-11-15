// The table of the objects' defaults (`OBJECT_DEFAULTS_SCHEMA`) is what a fresh object of each kind
// holds, made again here: a default changed in a constructor and not printed again fails. Every
// field a form draws says its plain kind's default as a JSON literal (`@defaultValue`), the table's;
// and no `@defaultValue` of the engine's source is prose a program cannot read.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { OBJECT_DEFAULTS_SCHEMA } from '../../packages/sdk-core/src/llm/objectDefaultsSchema.ts'
import type { ObjectDefault } from '../../packages/sdk-core/src/llm/types.ts'
import { MATERIAL_BOOKKEEPING } from '../../packages/sdk-core/src/world/material/material.ts'
import { resolvedMobility } from '../../packages/sdk-browser/src/lighting/shadows/casters/castFlags.ts'
import { reverbDistances } from '../../packages/sdk-browser/src/modules/audio/attenuation.ts'
import { objectDefaults, printedChannel, sameRow } from '../build/shared-rules/objectDefaults.ts'
import { isTestModule, repositoryFiles, REPOSITORY_ROOT } from '../git/repository-files.ts'
import { objectFields, type ObjectType } from './object-fields.ts'

/** A row's place: its type, kind and field. */
const placeOf = (row: ObjectDefault) => `${row.type}${row.kind ? `(${row.kind})` : ''}.${row.field}`

test('the published defaults are what a fresh object of each kind holds', () => {
  const fresh = objectDefaults()
  assert.deepEqual(OBJECT_DEFAULTS_SCHEMA.types, fresh.types, 'the kinds of each type')
  const published = new Map(OBJECT_DEFAULTS_SCHEMA.defaults.map((row) => [placeOf(row), row]))
  const held = new Map(fresh.defaults.map((row) => [placeOf(row), row]))
  const drifted = [...new Set([...published.keys(), ...held.keys()])].filter(
    (place) => JSON.stringify(published.get(place)) !== JSON.stringify(held.get(place)),
  )
  assert.deepEqual(
    drifted.map(
      (place) =>
        `${place}: published ${JSON.stringify(published.get(place)?.default)}, held ${JSON.stringify(held.get(place)?.default)}`,
    ),
    [],
    'run `pnpm run generate:shared-rules`',
  )
  assert.deepEqual(OBJECT_DEFAULTS_SCHEMA.defaults, fresh.defaults, 'in the same order')
})

test('a colour reads alike whatever engine decoded it: its channels printed short of their last digits', () => {
  // The outline's 0x1c channel as Node 22's and Node 26's `Math.pow` decode it from sRGB.
  assert.equal(printedChannel(0.011612245179743887), printedChannel(0.011612245179743885))
  const colours = OBJECT_DEFAULTS_SCHEMA.defaults.filter((row) => row.format === 'color')
  assert.ok(colours.length > 0)
  for (const row of colours)
    for (const channel of row.default as number[])
      assert.equal(channel, printedChannel(channel), `${placeOf(row)}: printed as it reads`)
})

test('a `resolved` value is what the engine’s resolver gives a fresh object, on an unset row alone', () => {
  const resolvers: Record<string, unknown> = {
    mobility: resolvedMobility(),
    reverbDistanceMin: reverbDistances({}).near,
    reverbDistanceMax: reverbDistances({}).far,
  }
  const resolved = OBJECT_DEFAULTS_SCHEMA.defaults.filter((row) => 'resolved' in row)
  assert.deepEqual(
    resolved.map((row) => `${placeOf(row)} ${JSON.stringify(row.resolved)}`),
    resolved.map((row) => `${placeOf(row)} ${JSON.stringify(resolvers[row.field])}`),
  )
  assert.deepEqual(
    resolved.filter((row) => row.default !== null).map(placeOf),
    [],
    'a default that is set resolves to itself',
  )
  assert.equal(resolved.length, 7, 'the mobilities and the reverb distances are resolved')
})

test('every field a form draws says its plain kind’s default as JSON, the table’s', () => {
  const fields = objectFields()
  const wrong: string[] = []
  for (const type of Object.keys(fields) as ObjectType[]) {
    assert.ok(fields[type].length > 0, `${type} has fields`)
    for (const { name, defaultText } of fields[type]) {
      const row = OBJECT_DEFAULTS_SCHEMA.defaults.find(
        (row) => row.type === type && row.field === name && row.kind === undefined,
      )
      // A material's bookkeeping (`version`) is no default a form shows; every other field has one.
      if (type === 'Material' && MATERIAL_BOOKKEEPING.has(name)) continue
      if (!row) {
        wrong.push(`${type}.${name}: no default in the table`)
        continue
      }
      let said: unknown
      try {
        said = JSON.parse(defaultText)
      } catch {
        wrong.push(`${type}.${name}: @defaultValue ${defaultText || '(none)'} is no JSON`)
        continue
      }
      if (JSON.stringify(said) !== JSON.stringify(row.default))
        wrong.push(
          `${type}.${name}: @defaultValue ${defaultText}, the engine makes ${JSON.stringify(row.default)}`,
        )
    }
  }
  assert.deepEqual(wrong, [])
})

test('a field whose default is null may be unset: its schema says so', () => {
  const fields: Record<
    string,
    Record<string, { nullable?: boolean }>
  > = OBJECT_DEFAULTS_SCHEMA.fields
  const unsettable = OBJECT_DEFAULTS_SCHEMA.defaults
    .filter((row) => row.default === null)
    .filter((row) => !fields[row.type]?.[row.field]?.nullable)
    .map((row) => `${row.type}${row.kind ? ` of kind ${row.kind}` : ''}.${row.field}`)
  assert.deepEqual(unsettable, [], 'a null default on a field never unset')
})

test('a kind keeps a row of its own where anything but its kind differs from the plain row', () => {
  const plain = { type: 'Light', field: 'angle', default: 1, resolved: 2 } as const
  assert.equal(sameRow({ ...plain, kind: 'spot' }, plain), true)
  assert.equal(sameRow({ ...plain, kind: 'spot', resolved: 3 }, plain), false)
  assert.equal(sameRow({ ...plain, kind: 'spot', format: 'color' }, plain), false)
  assert.equal(sameRow({ ...plain, kind: 'spot', default: 0 }, plain), false)
})

test('no row is a trigger that holds nothing or a bookkeeping flag of the objects', () => {
  const bookkeeping = ['needsUpdate', 'matrixWorldNeedsUpdate', 'matrixAutoUpdate']
  const rows = OBJECT_DEFAULTS_SCHEMA.defaults.filter((row) => bookkeeping.includes(row.field))
  assert.deepEqual(rows.map(placeOf), [])
  const drawn = Object.values(objectFields()).flatMap((list) => list.map(({ name }) => name))
  assert.deepEqual(
    drawn.filter((name) => bookkeeping.includes(name)),
    [],
  )
})

/** Every `@defaultValue` of the module `file` that is no JSON literal, by line. */
function proseDefaults(file: string) {
  const text = readFileSync(join(REPOSITORY_ROOT, file), 'utf8')
  if (!text.includes('@defaultValue')) return []
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
  const found = new Set<string>()
  const visit = (node: ts.Node) => {
    for (const tag of ts.getJSDocTags(node))
      if (tag.tagName.text === 'defaultValue') {
        const value = (ts.getTextOfJSDocComment(tag.comment) ?? '').trim()
        try {
          JSON.parse(value)
        } catch {
          const line = source.getLineAndCharacterOfPosition(tag.getStart()).line + 1
          found.add(`${file}:${line}: ${value.replace(/\s+/g, ' ')}`)
        }
      }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return [...found]
}

test('no @defaultValue of the engine’s source is prose: each is a JSON literal', () => {
  const files = (repositoryFiles() ?? []).filter(
    (file) => /^packages\/[^/]+\/src\/.*\.m?ts$/.test(file) && !isTestModule(file),
  )
  assert.ok(files.length > 1000, 'the engine’s modules are read')
  assert.deepEqual(files.flatMap(proseDefaults), [])
})
