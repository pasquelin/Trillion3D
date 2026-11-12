// `Fields.defaultOf`: the default of a field for the kind of an object, as the maker of that kind
// makes it of no option — Unreal's class default object —: for every field of every kind of every
// type, what a fresh object of that kind reads by name, whatever the object asked holds; read once
// a kind, then shared and frozen, the same value at every call; refused as `get` refuses.
import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import { light } from '../../../sdk-core/src/world/light/light.ts'
import { material } from '../../../sdk-core/src/world/material/index.ts'
import { effect } from '../../../sdk-core/src/world/effect/index.ts'
import { geometry } from '../../../sdk-core/src/world/geometry/index.ts'
import { Mesh, type Primitive } from '../../../sdk-core/src/world/object/mesh.ts'
import { OBJECT_DEFAULTS_SCHEMA } from '../../../sdk-core/src/llm/objectDefaultsSchema.ts'
import { FIELD_KINDS } from '../../../sdk-core/src/world/fields/fieldTables.ts'
import { fields, type Fields } from './fieldsFamily.ts'
import { fieldMakers, ownerOf, thrown, type FieldMaker } from './fieldMakers.fixture.ts'

/** The fields by name, loaded once. */
let byName: Fields
before(async () => {
  byName = await fields()
})

/** Each kind of every type, by its name, and its maker of no option: each member of the families
 *  that makes one (`fieldMakers`), and a mesh of each primitive the schema publishes. */
const kinds = (): [string, FieldMaker][] => [
  ...fieldMakers().map(([name, make]): [string, FieldMaker] => [name, make]),
  ...OBJECT_DEFAULTS_SCHEMA.types.Mesh.kinds.map((primitive): [string, FieldMaker] => [
    `mesh ${primitive}`,
    () => new Mesh(geometry.box(1, 1, 1), material.meshStandard(), primitive as Primitive),
  ]),
]

test('the default of every field of every kind is what a fresh object of that kind reads by name', () => {
  const made = kinds()
  const differ: string[] = []
  for (const [name, make] of made) {
    const asked = make()
    const type = ownerOf(asked)!
    // The object asked holds other values: its defaults are its kind's, not its own. A switch
    // another one it holds excludes stays as it is.
    const fieldKinds: Readonly<Record<string, unknown>> = FIELD_KINDS[type]
    for (const field of Object.keys(fieldKinds))
      if (fieldKinds[field] === 'boolean')
        try {
          byName.set(asked, field, !byName.get(asked, field))
        } catch {
          continue
        }
    const fresh = make()
    for (const field of Object.keys(FIELD_KINDS[type])) {
      const [own, held] = [byName.defaultOf(asked, field), byName.get(fresh, field)]
      if (JSON.stringify(own) !== JSON.stringify(held))
        differ.push(`${name}.${field}: ${JSON.stringify(own)}, fresh ${JSON.stringify(held)}`)
    }
  }
  assert.deepEqual(differ, [])
  assert.ok(made.length > 30, `${made.length} kinds`)
})

test('a default is its kind’s maker’s: a sun’s and a lamp’s differ, a physical material’s own parameters', () => {
  const [sun, lamp] = [light.directional(), light.point()]
  assert.deepEqual(
    [byName.defaultOf(sun, 'angularRadius'), byName.defaultOf(lamp, 'angularRadius')],
    [light.directional().angularRadius, 0],
  )
  assert.deepEqual(
    [byName.defaultOf(sun, 'intensity'), byName.defaultOf(lamp, 'intensity')],
    [10, 5000],
  )
  assert.deepEqual(
    [byName.defaultOf(sun, 'shadowsFog'), byName.defaultOf(lamp, 'shadowsFog')],
    [true, false],
  )
  assert.deepEqual(
    [
      byName.defaultOf(material.meshPhysical({ ior: 1.3 }), 'ior'),
      byName.defaultOf(material.meshStandard(), 'ior'),
    ],
    [1.5, null],
  )
  assert.deepEqual(byName.defaultOf(effect.bloom({ intensity: 2 }), 'intensity'), 0.675)
})

test('a default is read once a kind, then shared and frozen: a call allocates nothing', () => {
  const [one, other] = [light.spot({ color: 0xff0000 }), light.spot()]
  const color = byName.defaultOf(one, 'color')
  assert.deepEqual(color, [1, 1, 1])
  assert.equal(byName.defaultOf(other, 'color'), color, 'the same array')
  assert.equal(
    byName.defaultOf(one, 'lightingChannels'),
    byName.defaultOf(other, 'lightingChannels'),
  )
  assert.ok(Object.isFrozen(color))
  assert.throws(() => (color as number[]).push(1), TypeError)
  assert.deepEqual(light.spot().color.toArray(), [1, 1, 1], 'the kind’s own untouched')
})

test('a default is refused as a read by name is, by name, and typed as it', () => {
  const lamp = light.point()
  for (const name of ['intensty', 7])
    assert.equal(
      thrown(() => byName.defaultOf(lamp, name as never)),
      thrown(() => byName.get(lamp, name as never)),
    )
  assert.match(
    thrown(() => byName.defaultOf({} as never, 'intensity' as never))!,
    /^TypeError: fields: /,
  )
  const cone: number = byName.defaultOf(light.spot(), 'outerConeAngle')
  const tint: readonly [number, number, number] = byName.defaultOf(lamp, 'color')
  assert.deepEqual([cone, tint], [light.spot().outerConeAngle, [1, 1, 1]])
  // @ts-expect-error -- no field of that name
  assert.throws(() => byName.defaultOf(lamp, 'intensty'))
})

test('a material instance’s default is its parent’s value, as Unreal’s reset to default reads its archetype', () => {
  const parent = material.meshStandard({ roughness: 0.25 })
  const instance = material.instance(parent)
  assert.equal(byName.defaultOf(instance, 'roughness'), 0.25)
  parent.roughness = 0.5
  assert.equal(byName.defaultOf(instance, 'roughness'), 0.5, 'read at the call')
  assert.equal(byName.defaultOf(parent, 'roughness'), 1, 'the parent’s own: its kind’s')
})
