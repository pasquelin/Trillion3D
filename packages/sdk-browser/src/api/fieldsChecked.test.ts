// Every field taken by name — a material's, a light's, a mesh's, each effect pass's — is an accessor
// made checked (`defineChecked`, `nodeChecker`, a material's own write, a pass's `written`): a typed
// write is refused as a write by name refuses it, with the very `TypeError`, nothing written; and a
// value is checked once a write, whether it is written, written by name or given to a maker.
import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import { light } from '../../../sdk-core/src/world/light/light.ts'
import { material } from '../../../sdk-core/src/world/material/index.ts'
import { object } from '../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../sdk-core/src/world/geometry/index.ts'
import { camera } from '../../../sdk-core/src/world/camera/index.ts'
import { FIELD_KINDS } from '../../../sdk-core/src/world/fields/fieldTables.ts'
import { fields, type Fields } from './fieldsFamily.ts'
import { fieldMakers, thrown } from './fieldMakers.fixture.ts'
import type { FieldOwner } from '../../../sdk-core/src/world/fields/fieldTypes.ts'

/** The fields by name, loaded once. */
let byName: Fields
before(async () => {
  byName = await fields()
})

/** Values of another kind than `kind`: what no write of a field of that kind takes. */
function otherKind(kind: unknown): unknown[] {
  if (kind === 'boolean') return [1, 'yes']
  if (kind === 'number') return [Number.NaN, Infinity, '1']
  if (kind === 'string') return [1]
  if (kind === 'color') return [[-1, 0, 0], Number.NaN]
  if (Array.isArray(kind)) return ['none of its names', 0]
  if (typeof kind === 'object' && kind !== null && 'numbers' in kind) return [[0], 'none']
  if (typeof kind === 'object' && kind !== null && 'brand' in kind) return [1, {}]
  if (typeof kind === 'object' && kind !== null && 'switchOr' in kind) return [Number.NaN, '1']
  return [{ channel0: 1 }, 7]
}

/** A maker of a fresh object of each type whose fields are taken by name, of no option. */
function makers(): Record<FieldOwner, () => object> {
  const found: Partial<Record<FieldOwner, () => object>> = {
    Mesh: () => object.mesh(geometry.box(1, 1, 1)),
  }
  for (const [, make, type] of fieldMakers()) found[type] ??= make
  return found as Record<FieldOwner, () => object>
}

test('a light’s render order is refused as a write by name refuses it, the order kept', () => {
  const lamp = light.point()
  const named = thrown(() => byName.set(light.point(), 'renderOrder', Number.NaN))
  assert.match(String(named), /^TypeError: light\.renderOrder: /)
  assert.equal(
    thrown(() => (lamp.renderOrder = Number.NaN)),
    named,
  )
  assert.equal(lamp.renderOrder, 0)
})

test('every typed write of every owner’s field is refused as a write by name refuses it, nothing written', () => {
  const differ: string[] = []
  let tried = 0
  for (const [type, make] of Object.entries(makers()) as [FieldOwner, () => object][]) {
    const kinds: Readonly<Record<string, unknown>> = FIELD_KINDS[type]
    for (const [field, kind] of Object.entries(kinds)) {
      // A light's or an outline's colour is held in place, with no setter: written by name alone.
      if (kind === 'color' && type !== 'Material') continue
      for (const value of otherKind(kind)) {
        const typed = make() as Record<string, unknown>
        const before = byName.get(typed as never, field as never)
        const write = thrown(() => (typed[field] = value))
        const named = thrown(() => byName.set(make() as never, field as never, value as never))
        tried++
        if (!write?.startsWith('TypeError: ') || write !== named)
          differ.push(`${type}.${field} = ${String(value)}: ${write} / ${named}`)
        if (!isDeepStrictEqual(byName.get(typed as never, field as never), before))
          differ.push(`${type}.${field}: written though refused`)
      }
    }
  }
  assert.deepEqual(differ, [])
  assert.ok(tried >= 500, `${tried} values tried`)
})

test('a value is checked once a write: typed, by name or given to its maker', () => {
  let reads = 0
  // A linear colour whose first channel only a check reads (`Color.set`), each read counted.
  const counted = () =>
    new Proxy([0.1, 0.2, 0.3], {
      get(target, key, receiver) {
        if (key === '0') reads++
        return Reflect.get(target, key, receiver) as unknown
      },
    })
  const count = (write: (value: never) => void) => {
    reads = 0
    write(counted() as never)
    return reads
  }
  const typed = count((value) => (material.meshStandard().emissive = value))
  const named = count((value) => byName.set(material.meshStandard(), 'emissive', value))
  const made = count((value) => material.meshStandard({ emissive: value }))
  assert.ok(typed > 0, 'a typed write is checked')
  assert.deepEqual({ named, made }, { named: typed, made: typed })
})

test('a light’s channels given to its maker are checked once, then held through their store', () => {
  let reads = 0
  // A set of channels whose first switch each check and each hold read (`isSwitchSet`, the mask).
  const counted = () =>
    new Proxy(
      { channel0: false, channel1: true, channel2: false },
      {
        get(target, key, receiver) {
          if (key === 'channel0') reads++
          return Reflect.get(target, key, receiver) as unknown
        },
      },
    )
  const count = (write: (value: never) => void) => {
    reads = 0
    write(counted() as never)
    return reads
  }
  const typed = count((value) => (light.point().lightingChannels = value))
  const named = count((value) => byName.set(light.point(), 'lightingChannels', value))
  const made = count((value) => light.point({ lightingChannels: value }))
  assert.ok(typed > 0, 'a typed write is checked')
  assert.deepEqual({ named, made }, { named: typed, made: typed }, 'the maker checks it once')
})

test('a light profile id of no character is refused alike, typed, by name and given to the maker', () => {
  const typed = thrown(() => (light.spot().iesProfile = ''))
  assert.match(
    String(typed),
    /^TypeError: light\.iesProfile: must be a string of at least one character, got $/,
  )
  assert.equal(
    thrown(() => byName.set(light.spot(), 'iesProfile', '')),
    typed,
  )
  assert.equal(
    thrown(() => light.spot({ iesProfile: '' })),
    typed,
  )
  const lamp = light.spot({ iesProfile: 'cache/a.ies' })
  assert.equal(lamp.iesProfile, 'cache/a.ies', 'an id of one character or more is worn')
})

test('a group’s and a camera’s fields are refused as a mesh’s, named as any node’s', () => {
  const mesh = object.mesh(geometry.box(1, 1, 1)) as unknown as Record<string, unknown>
  for (const node of [object.group(), camera.perspective()] as unknown as Record<string, unknown>[])
    for (const [field, value] of [
      ['visible', 1],
      ['castShadow', 'yes'],
      ['name', 5],
      ['renderOrder', Number.NaN],
      ['castContactShadow', 0],
      ['lightingChannels', { channel0: 1 }],
      ['maxDrawDistance', -1],
    ] as const) {
      const before = node[field]
      const refused = thrown(() => (node[field] = value))
      assert.equal(
        refused,
        thrown(() => (mesh[field] = value))?.replace('TypeError: mesh.', 'TypeError: object.'),
        `${field} = ${String(value)}`,
      )
      assert.ok(isDeepStrictEqual(node[field], before), `${field}: a refused write changes nothing`)
    }
})
