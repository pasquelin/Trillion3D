// The names the engine removed (`REMOVED_KEYS`) are declared whole: every row of the table of renamed fields
// (`RENAMED.key`) names a field one of the engine's tables of names holds, or one declared removed, never both. The tables
// read: the settings' families, the world options placed in them, read once or written through a member, the fields a
// material, a light, a mesh and an effect take by name (`FIELD_KINDS`), the mesh build's rules, the height fog's, and what
// a mesh, a light and a material hold as their own members (a node's switches, a light's pattern). A name declared removed is
// also spelt in no source of the engine but the table's own file: a field the tables above miss cannot hide behind it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { currentKeys, REMOVED_KEYS, removedName, renamed, RENAMED } from './renamedNames.ts'
import { familyOfSetting } from '../runtime/settingFamilies.ts'
import { PLACED_IN } from '../runtime/placedOptions.ts'
import { WORLD_OPTION_MEMBERS, WORLD_READ_ONCE } from '../world/fields/worldOptionTables.ts'
import { FIELD_KINDS } from '../world/fields/fieldTables.ts'
import { MESH_BUILD_RULES } from './meshBuildAbi.ts'
import { HEIGHT_FOG_RULES } from '../scene/core/fogHeight.ts'
import { object } from '../world/object/index.ts'
import { geometry } from '../world/geometry/index.ts'
import { material } from '../world/material/index.ts'
import { light } from '../world/light/light.ts'

const named = new Set<string>([
  ...Object.values(PLACED_IN).flat(),
  ...Object.keys(WORLD_OPTION_MEMBERS),
  ...WORLD_READ_ONCE,
  ...Object.values(FIELD_KINDS).flatMap((kinds) => Object.keys(kinds)),
  ...Object.keys(MESH_BUILD_RULES),
  ...Object.keys(HEIGHT_FOG_RULES),
])
const members = [
  object.mesh(geometry.box(1, 1, 1), material.meshStandard({})),
  light.spot({}),
  material.meshStandard({}),
]

/** Whether one of the engine's tables of names holds `name`. */
const held = (name: string) =>
  familyOfSetting(name) !== undefined ||
  named.has(name) ||
  members.some((member) => Reflect.has(member, name))

/** The engine's sources: every TypeScript and WGSL file of its packages' `src`, tests and fixtures apart. */
function sources(dir = join(import.meta.dirname, '../../..')): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory())
      return entry.name === 'node_modules' || entry.name.startsWith('.') ? [] : sources(path)
    return /\.(ts|wgsl)$/.test(entry.name) && !/\.(test|fixture)\.ts$/.test(entry.name)
      ? [path]
      : []
  })
}

test('every renamed field names a field the engine holds, or one declared removed, never both', () => {
  const neither = Object.entries(RENAMED.key).filter(
    ([, name]) => !held(name) && !REMOVED_KEYS.has(name),
  )
  const both = [...REMOVED_KEYS].filter(held)
  assert.deepEqual(neither, [], 'renamed to a field no table holds: removed, and not declared so')
  assert.deepEqual(both, [], 'declared removed, and held')
  const targets = new Set(Object.values(RENAMED.key))
  assert.deepEqual(
    [...REMOVED_KEYS].filter((name) => !targets.has(name)),
    [],
    'declared removed, and no row names it',
  )
})

test('a name declared removed is spelt in no source of the engine but the table’s own', () => {
  const table = join(import.meta.dirname, 'renamedNames.ts')
  const spelt = sources()
    .filter((path) => path !== table)
    .flatMap((path) => {
      const text = readFileSync(path, 'utf8')
      return [...REMOVED_KEYS]
        .filter((name) => new RegExp(`\\b${name}\\b`).test(text))
        .map((name) => `${name} in ${path}`)
    })
  assert.deepEqual(spelt, [])
})

test('every old name is read under its new one and said so, but an old name of a field removed since: left out, said removed', (t) => {
  const warned = t.mock.method(console, 'warn', () => {})
  for (const [old, name] of Object.entries(RENAMED.key)) {
    const removed = REMOVED_KEYS.has(name)
    assert.deepEqual(currentKeys({ [old]: 1 }), removed ? {} : { [name]: 1 }, old)
    assert.equal(renamed('key', old), removed ? old : name, old)
    assert.equal(removedName(old), removed, old)
    assert.equal(
      String(warned.mock.calls.at(-1)?.arguments[0]),
      removed
        ? `[trillion3d] "${old}" was removed: left out`
        : `[trillion3d] "${old}" is now "${name}": read as "${name}"`,
    )
  }
  assert.equal(warned.mock.calls.length, Object.keys(RENAMED.key).length, 'each old name said once')
})
