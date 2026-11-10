import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import { light } from '../../../sdk-core/src/world/light/light.ts'
import { material } from '../../../sdk-core/src/world/material/index.ts'
import type { Material } from '../../../sdk-core/src/world/material/material.ts'
import { MATERIAL_COLOURS } from '../../../sdk-core/src/world/material/material.ts'
import { Color } from '../../../sdk-core/src/world/math/color.ts'
import { UNSET_FIELDS } from '../../../sdk-core/src/world/fields/fieldTables.ts'
import { fields, type Fields } from './fieldsFamily.ts'

// A colour by name: given to its member as it came, set in place where the member has no setter,
// held to its rule, unset where the object may leave it unset.

/** The fields by name, loaded once: every call below checked and written at once. */
let byName: Fields
before(async () => {
  byName = await fields()
})

/** A material of `kind` and the writes its wearers hear. */
function heard(make: () => Material = material.meshStandard) {
  const made = make()
  const told = { writes: 0 }
  made._listeners.subscribe(() => void told.writes++)
  return { made, told }
}

test('a colour by name is given to the member as it came: a material holds a colour given it, as its typed member does', () => {
  const [typed, named] = [material.meshStandard(), material.meshStandard()]
  const [given, other] = [new Color('#ff0000'), new Color('#ff0000')]
  typed.color = given
  byName.set(named, 'color', other)
  given.set('#00ff00')
  other.set('#00ff00')
  assert.equal(named.color, other, 'the colour given, held')
  assert.deepEqual(byName.get(named, 'color'), byName.get(typed, 'color'))
})

test('a material instance refuses a write by name as it refuses its typed member, its parent unchanged', () => {
  const parent = material.meshStandard({ color: 0xffffff })
  const instance = material.instance(parent)
  const { version } = parent
  const refusal = (write: () => void) =>
    assert.throws(write, /an instance changes only its parameters/)
  for (const [field, value] of [
    ['color', '#ff0000'],
    ['emissive', [1, 0, 0]],
    ['roughness', 0.5],
  ] as const) {
    refusal(() => Object.assign(instance, { [field]: value }))
    refusal(() => byName.set(instance, field, value))
  }
  assert.deepEqual(
    [parent.color.toArray(), parent.emissive.toArray(), parent.roughness, parent.version],
    [[1, 1, 1], [0, 0, 0], 1, version],
    'the parent unchanged',
  )
})

test('a colour a material may leave unset is cleared by name with null, as its member is with undefined', () => {
  const { made, told } = heard(material.meshPhysical)
  byName.set(made, 'sheenColor', [1, 0, 0])
  byName.set(made, 'sheenColor', null)
  assert.equal(byName.get(made, 'sheenColor'), null, 'unset')
  assert.equal(made.sheenColor, undefined)
  const typed = material.meshPhysical()
  typed.sheenColor = [0, 1, 0]
  typed.sheenColor = undefined
  assert.equal(typed.sheenColor, undefined, 'the member clears it too')
  assert.ok(told.writes >= 2, 'the wearers told')
  // A colour never unset (`UNSET_FIELDS`) refuses null on its member too, and keeps its value.
  const unset: readonly string[] = UNSET_FIELDS.Material
  for (const field of MATERIAL_COLOURS) {
    const kept = material.meshPhysical({ [field]: 0x336699 })
    const clear = () => Object.assign(kept, { [field]: null })
    if (unset.includes(field)) assert.doesNotThrow(clear, field)
    else assert.throws(clear, TypeError, `${field} is never unset`)
    if (!unset.includes(field)) assert.ok(kept[field] instanceof Color, `${field} kept`)
  }
})

test('a light colour held to a rule takes every colour form, each channel held to the rule', () => {
  const sun = light.directional()
  byName.set(sun, 'shaftBloomTint', 0xff0000)
  assert.deepEqual(byName.get(sun, 'shaftBloomTint'), [1, 0, 0])
  byName.set(sun, 'shaftBloomTint', 'blue')
  assert.deepEqual(byName.get(sun, 'shaftBloomTint'), [0, 0, 1])
  byName.set(sun, 'cloudScatteredLuminanceScale', [2, 3, 4])
  assert.deepEqual(byName.get(sun, 'cloudScatteredLuminanceScale'), [2, 3, 4], 'past 1 if ruled so')
  assert.throws(() => byName.set(sun, 'shaftBloomTint', [1, -1, 0]), /light\.shaftBloomTint/)
})

test('a colour a light holds behind a getter alone is written by name in place, as its other held colours', () => {
  const sun = light.directional()
  const held = sun.sunDiskTint
  byName.set(sun, 'sunDiskTint', [1, 0, 0])
  assert.equal(sun.sunDiskTint, held, 'the colour held, set in place')
  assert.deepEqual(
    [held.toArray(), byName.get(sun, 'sunDiskTint')],
    [
      [1, 0, 0],
      [1, 0, 0],
    ],
  )
})
