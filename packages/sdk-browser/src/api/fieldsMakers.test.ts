// Every maker of an object whose fields are taken by name — each light (`light.spot({ ... })`), each
// material (`material.meshStandard({ ... })`), each effect pass (`effect.bloom({ ... })`) — checks the
// options it is given as a write by name checks them (`Fields.set`): a value refused by name is
// refused by the maker with the very error, naming the field, and nothing is made — no node's
// slot, no texture heard —; a value taken by name is taken by the maker. The values tried are read
// off each field's kind (`FIELD_KINDS`) and the bounds the schema publishes of it, never listed.
import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import { light } from '../../../sdk-core/src/world/light/light.ts'
import { material } from '../../../sdk-core/src/world/material/index.ts'
import { effect } from '../../../sdk-core/src/world/effect/index.ts'
import { Texture } from '../../../sdk-core/src/world/texture/texture.ts'
import { heldMaterialCopy } from '../../../sdk-core/src/world/material/materialInstance.ts'
import { OBJECT_DEFAULTS_SCHEMA } from '../../../sdk-core/src/llm/objectDefaultsSchema.ts'
import { FIELD_KINDS } from '../../../sdk-core/src/world/fields/fieldTables.ts'
import type { FieldOwner } from '../../../sdk-core/src/world/fields/fieldTypes.ts'
import { fields, type Fields } from './fieldsFamily.ts'
import { fieldMakers, thrown } from './fieldMakers.fixture.ts'

/** The fields by name, loaded once. */
let byName: Fields
before(async () => {
  byName = await fields()
})

/** Values `type`'s field `field` takes none of: of another kind, and just past each bound the
 *  schema publishes of it (`OBJECT_DEFAULTS_SCHEMA.fields`). */
function refused(type: FieldOwner, field: string): unknown[] {
  const listed = (FIELD_KINDS[type] as Readonly<Record<string, unknown>>)[field]
  // A value or a switch (`switchOr`) refuses what its value refuses; a word or a branded object
  // (`brand`) a number.
  const beside = typeof listed === 'object' && listed !== null ? listed : {}
  const kind = 'switchOr' in beside ? beside.switchOr : 'brand' in beside ? 'string' : listed
  if (kind === 'color') return [[-1, 0, 0], [1, 1], Number.NaN]
  if (kind === 'boolean' || kind === 'string') return [1]
  if (Array.isArray(kind)) return ['none of its names', 0]
  if (typeof kind === 'object' && kind !== null && 'numbers' in kind)
    return [[0], new Array(kind.numbers as number).fill(Number.NaN)]
  if (typeof kind === 'object' && kind !== null) return [{ channel0: 1 }, true]
  const {
    type: whole,
    minimum,
    exclusiveMinimum,
    maximum,
    exclusiveMaximum,
  } = OBJECT_DEFAULTS_SCHEMA.fields[type][field]!
  return [
    Number.NaN,
    Infinity,
    '1',
    ...(minimum === undefined ? [] : [minimum - 1]),
    ...(exclusiveMinimum === undefined ? [] : [exclusiveMinimum]),
    ...(maximum === undefined ? [] : [maximum + 1]),
    ...(exclusiveMaximum === undefined ? [] : [exclusiveMaximum]),
    ...(whole === 'integer' ? [(minimum ?? exclusiveMinimum ?? 0) + 1.5] : []),
  ]
}

test('every maker refuses an option a write by name refuses, with the same error, and takes what it takes', () => {
  const differ: string[] = []
  let tried = 0
  for (const [name, make, type] of fieldMakers())
    for (const field of Object.keys(FIELD_KINDS[type])) {
      for (const value of refused(type, field)) {
        const named = thrown(() => byName.set(make(), field, value))
        const made = thrown(() => make({ [field]: value }))
        tried++
        if (!named || made !== named)
          differ.push(`${name}.${field} = ${JSON.stringify(value)}: ${made} / by name ${named}`)
      }
      const taken = byName.get(make(), field)
      const made = thrown(() => make({ [field]: taken }))
      if (made) differ.push(`${name}.${field} = ${JSON.stringify(taken)}: ${made}`)
    }
  assert.deepEqual(differ, [])
  assert.ok(tried > 2000, `${tried} values tried`)
})

test('a refused option makes nothing: no node’s slot, no texture heard', () => {
  const at = (node: { id: string }) => Number(node.id.slice('node-'.length))
  for (const [kind, make] of Object.entries(light)) {
    const first = make()
    assert.throws(
      () => make({ position: [1, 2, 3], outerConeAngle: -1 }),
      /^TypeError: light\.outerConeAngle: must be a finite number above 0, got -1$/,
      kind,
    )
    assert.equal(at(make()) - at(first), 2, `${kind}: the next light is the one after its target`)
  }
  const map = new Texture()
  assert.throws(
    () => material.meshStandard({ map, roughness: Number.NaN }),
    /^TypeError: material\.roughness: must be a finite number, got NaN$/,
  )
  assert.equal(map._listeners.size, 0, 'the map heard by no material')
})

test('the editor’s cases: a spot’s cone below 0 and a roughness of none are refused by name', () => {
  const spot = light.spot()
  for (const run of [
    () => light.spot({ outerConeAngle: -1 }),
    () => byName.set(spot, 'outerConeAngle', -1),
  ])
    assert.throws(run, /^TypeError: light\.outerConeAngle: must be a finite number above 0/)
  for (const run of [
    () => material.meshStandard({ roughness: Number.NaN }),
    () => byName.set(material.meshStandard(), 'roughness', Number.NaN),
  ])
    assert.throws(run, /^TypeError: material\.roughness: must be a finite number, got NaN$/)
  assert.equal(spot.outerConeAngle, light.spot().outerConeAngle, 'nothing written')
})

test('a maker reads an option of none as the field’s default for its kind; a write by name unsets alone', () => {
  assert.equal(effect.motionBlur({ amount: null }).amount, 0.05)
  assert.equal(light.point({ intensity: null as never }).intensity, light.point().intensity)
  assert.deepEqual(byName.get(material.volume({ albedo: null as never }), 'albedo'), [1, 1, 1])
  assert.throws(
    () => byName.set(effect.motionBlur(), 'amount', null as never),
    /^TypeError: motionBlur\.amount: is never unset/,
  )
  // The review's cases: a kind's start is never erased by a parameter of none.
  const none = null as never
  assert.deepEqual(
    [
      material.shadow({ opacity: none }).opacity,
      byName.get(material.shadow({ color: none }), 'color'),
      material.sprite({ transparent: none }).transparent,
      material.meshPhong({ shininess: undefined }).shininess,
      material.meshPhysical({ ior: none }).ior,
    ],
    [0.5, [0, 0, 0], true, 30, 1.5],
  )
  // Every kind, every field: none is what `defaultOf` says, never an unset value of its own.
  const differ: string[] = []
  for (const [name, make, type] of fieldMakers())
    for (const field of Object.keys(FIELD_KINDS[type]))
      for (const value of [null, undefined]) {
        const made = byName.get(make({ [field]: value }), field)
        const fresh = byName.defaultOf(make(), field)
        if (!isDeepStrictEqual(made, fresh))
          differ.push(`${name}.${field} = ${String(value)}: ${String(made)} / ${String(fresh)}`)
      }
  assert.deepEqual(differ, [])
})

/** Whether a typed write of `type`'s `field` to `made` is checked: a material's every field (its
 *  member's write), any other's where it is an accessor; a field held in place (a light's `color`,
 *  written with `set`) or a plain one (`renderOrder`) has none. */
function typedChecked(made: object, type: FieldOwner, field: string) {
  if (type === 'Material') return true
  for (let on: object | null = made; on; on = Object.getPrototypeOf(on) as object | null) {
    const found = Object.getOwnPropertyDescriptor(on, field)
    if (found) return found.set !== undefined
  }
  return false
}

test('a typed write, a write by name and a maker refuse and take alike, field by field, the value kept', () => {
  const differ: string[] = []
  let tried = 0
  for (const [name, make, type] of fieldMakers())
    for (const field of Object.keys(FIELD_KINDS[type])) {
      if (!typedChecked(make(), type, field)) continue
      for (const value of [...refused(type, field), byName.get(make(), field)]) {
        const typed = make() as unknown as Record<string, unknown>
        const before = byName.get(typed as never, field)
        const write = thrown(() => (typed[field] = value))
        const named = thrown(() => byName.set(make(), field, value))
        const made = thrown(() => make({ [field]: value }))
        tried++
        if (write !== named || made !== named)
          differ.push(`${name}.${field} = ${JSON.stringify(value)}: ${write} / ${named} / ${made}`)
        if (write && !isDeepStrictEqual(byName.get(typed as never, field), before))
          differ.push(`${name}.${field}: written though refused`)
      }
    }
  assert.deepEqual(differ, [])
  assert.ok(tried > 2000, `${tried} values tried`)
})

test('the review’s cases: a typed write is refused as by name, a copy of what a material holds never', () => {
  const cases: [() => unknown, RegExp][] = [
    [() => (light.spot().outerConeAngle = 0), /^TypeError: light\.outerConeAngle: must be/],
    [() => (light.point().intensity = Number.NaN), /^TypeError: light\.intensity: must be/],
    [() => (material.meshStandard().roughness = Number.NaN), /^TypeError: material\.roughness/],
    [() => (material.shadow().side = 'Front' as never), /^TypeError: material\.side: must be/],
  ]
  for (const [write, refusal] of cases) assert.throws(write, refusal)
  // A value held past the check — written straight into the material — is copied as it is.
  const held = material.meshStandard()
  Object.defineProperty(held, 'roughness', { value: Number.NaN, enumerable: true, writable: true })
  assert.ok(Number.isNaN(held.clone().roughness), 'a copy is no maker input')
  assert.ok(Number.isNaN(heldMaterialCopy(held).roughness), 'nor is a world’s')
})

test('what a member reads beside its kind is taken by name as by the maker: a profile read, a shadow distance’s switch', () => {
  const profile = {
    isLightProfile: true as const,
    id: 'profile-of-a-test',
    brightness: 1000,
    texels: new Uint16Array(256 * 256),
  }
  const made = light.spot({ iesProfile: profile })
  const named = light.spot()
  byName.set(named, 'iesProfile', profile)
  assert.deepEqual([made.iesProfile, named.iesProfile], [profile.id, profile.id])
  assert.throws(() => light.spot({ iesProfile: { id: 'x' } as never }), /light\.iesProfile: must/)
  const sun = light.directional({ shadowDistance: false })
  // Typed a number by name, the switch is read at run time as its member reads it.
  byName.set(sun, 'shadowDistance', true as never)
  assert.deepEqual(
    [light.directional({ shadowDistance: false }).shadowDistance, sun.shadowDistance],
    [0, 400],
  )
})
