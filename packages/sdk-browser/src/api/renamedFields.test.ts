// An object's field written and read by name (`Fields.set`, `Fields.get`, `Fields.defaultOf`) under
// the name it had before the engine renamed it (`RENAMED.key`) is its new-named field: a material's,
// a light's, a mesh's, each as its twin written under the new name; a material's value written by
// name under its old name (`RENAMED_VALUES`) is its new value, as the material's own write takes it.
import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'
import { before, test } from 'node:test'
import { RENAMED, RENAMED_VALUES } from '../../../sdk-core/src/contracts/renamedNames.ts'
import type { Kind } from '../../../sdk-core/src/world/fields/fieldCheck.ts'
import { FIELD_KINDS } from '../../../sdk-core/src/world/fields/fieldTables.ts'
import type { FieldOwner, FieldTarget } from '../../../sdk-core/src/world/fields/fieldTypes.ts'
import { geometry } from '../../../sdk-core/src/world/geometry/index.ts'
import { light } from '../../../sdk-core/src/world/light/light.ts'
import { material } from '../../../sdk-core/src/world/material/index.ts'
import { Mesh } from '../../../sdk-core/src/world/object/mesh.ts'
import { fields, type Fields } from './fieldsFamily.ts'

let byName: Fields
before(async () => {
  byName = await fields()
})

/** `byName` called as a page's untyped code calls it: with any name, an old one too, which the
 *  types no longer offer. */
const untyped = () =>
  byName as unknown as {
    get(target: FieldTarget, name: string): unknown
    set(target: FieldTarget, name: string, value: unknown): void
    defaultOf(target: FieldTarget, name: string): unknown
  }

/** The makers of each type whose fields were renamed: a light of each kind a field may be one's
 *  alone (a directional light's shadow cascade, a rectangle's pattern cone). */
const MAKERS: Partial<Record<FieldOwner, readonly (() => FieldTarget)[]>> = {
  Material: [() => material.meshStandard()],
  Light: [() => light.directional(), () => light.rectArea(), () => light.point()],
  Mesh: [() => new Mesh(geometry.box(1, 1, 1), material.meshStandard())],
}

/** A value of `kind` other than `now`. */
function another(kind: Kind, now: unknown): unknown {
  if (kind === 'boolean') return !now
  if (kind === 'number') return (now as number) + 1
  if (Array.isArray(kind)) return kind.find((name) => name !== now)
  if (typeof kind === 'object' && 'switchOr' in kind) return typeof now === 'number' ? now + 1 : 10
  if (typeof kind === 'object' && 'switches' in kind) {
    const switches = { ...(now as Record<string, boolean>) }
    const [first] = kind.switches
    switches[first!] = !switches[first!]
    return switches
  }
  return undefined
}

/** A twin made by the first of `makers` whose field `name` takes `another` value written by name,
 *  and that value. */
function twinOf(makers: readonly (() => FieldTarget)[], kind: Kind, name: string) {
  for (const make of makers) {
    const twin = make()
    const now = byName.get(twin, name)
    const value = another(kind, now)
    byName.set(twin, name, value)
    if (!isDeepStrictEqual(byName.get(twin, name), now)) return { make, twin, value }
  }
  return assert.fail(`${name}: no object takes another value`)
}

test('every renamed field of a material, a light and a mesh, written and read by its old name, is its new one', (t) => {
  t.mock.method(console, 'warn', () => {})
  let written = 0
  for (const [type, makers] of Object.entries(MAKERS) as [FieldOwner, (() => FieldTarget)[]][]) {
    const kinds: Readonly<Record<string, Kind>> = FIELD_KINDS[type]
    for (const [old, name] of Object.entries(RENAMED.key)) {
      if (!Object.hasOwn(kinds, name)) continue
      const { make, twin, value } = twinOf(makers, kinds[name]!, name)
      const made = make()
      const page = untyped()
      assert.deepEqual(page.defaultOf(made, old), page.defaultOf(made, name), `${old}'s default`)
      page.set(made, old, value)
      assert.deepEqual(page.get(made, name), page.get(twin, name), `${type}.${old} as ${name}`)
      assert.deepEqual(page.get(made, old), page.get(twin, name), `${type}.${old} read back`)
      written++
    }
  }
  assert.ok(written >= 14, `${written} renamed fields written by name`)
})

test("every renamed value of a material's field, written by name under its old and new key, reads back as its new value", (t) => {
  t.mock.method(console, 'warn', () => {})
  const kinds: Readonly<Record<string, Kind>> = FIELD_KINDS.Material
  const page = untyped()
  let written = 0
  for (const [field, values] of Object.entries(RENAMED_VALUES)) {
    if (!Object.hasOwn(kinds, field)) continue
    const keys = [
      field,
      ...Object.entries(RENAMED.key).flatMap(([old, name]) => (name === field ? [old] : [])),
    ]
    for (const key of keys)
      for (const [old, name] of Object.entries(values)) {
        const made = material.meshStandard()
        page.set(made, key, old)
        assert.equal(page.get(made, field), name, `${key}: '${old}' as '${name}'`)
        assert.equal(page.get(made, key), name, `${key}: '${old}' read back`)
        written++
      }
  }
  assert.ok(written >= 9, `${written} renamed values written by name`)
})
