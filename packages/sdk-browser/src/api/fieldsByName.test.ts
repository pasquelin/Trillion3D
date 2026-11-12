import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import { geometry } from '../../../sdk-core/src/world/geometry/index.ts'
import { light } from '../../../sdk-core/src/world/light/light.ts'
import { material } from '../../../sdk-core/src/world/material/index.ts'
import type { Material } from '../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../sdk-core/src/world/object/mesh.ts'
import { Color } from '../../../sdk-core/src/world/math/color.ts'
import { FIELD_KINDS } from '../../../sdk-core/src/world/fields/fieldTables.ts'
import type { FieldTarget } from '../../../sdk-core/src/world/fields/fieldTypes.ts'
import { fields, type Fields } from './fieldsFamily.ts'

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

test('the fields by name load once: every call answers the same object', async () => {
  assert.equal(await fields(), byName)
})

test('a material field written by name is the write a page’s code makes: same value, version, wearers told', () => {
  const typed = heard()
  const named = heard()
  typed.made.roughness = 0.4
  byName.set(named.made, 'roughness', 0.4)
  const held = named.made.color
  // Its member, written a colour value as a saved file gives one: the colour it holds set in place.
  Object.assign(typed.made, { color: '#ff8000' })
  byName.set(named.made, 'color', '#ff8000')
  typed.made.side = 'double'
  byName.set(named.made, 'side', 'double')
  assert.deepEqual(
    [named.made.roughness, named.made.color.toArray(), named.made.side],
    [typed.made.roughness, typed.made.color.toArray(), typed.made.side],
  )
  assert.equal(named.made.version, typed.made.version, 'the same writes counted')
  assert.equal(named.told.writes, typed.told.writes, 'the wearers told the same')
  assert.ok(named.told.writes >= 3)
  assert.equal(named.made.color, held, 'the colour held, set in place')
})

test('a field read by name is what set takes back: a colour its linear channels, unset null', () => {
  const { made } = heard()
  assert.deepEqual(byName.get(made, 'color'), [1, 1, 1])
  byName.set(made, 'emissive', [0.5, 0.25, 0])
  assert.deepEqual(byName.get(made, 'emissive'), [0.5, 0.25, 0])
  const quality = 'translucentDirectionalLightShadowQuality'
  assert.equal(byName.get(made, quality), null, 'declared, unset')
  byName.set(made, quality, 1)
  assert.equal(made.translucentDirectionalLightShadowQuality, 1, 'a field only declared is written')
  byName.set(made, quality, null)
  assert.equal(byName.get(made, quality), null, 'and unset again')
  const glass = material.meshPhysical()
  byName.set(glass, 'ior', 1.33)
  assert.equal(byName.get(glass, 'ior'), 1.33, 'a kind’s own parameter')
})

test('a name or a value a material does not take is refused by name, the material unchanged', () => {
  const { made, told } = heard()
  const refused: [string, unknown, RegExp][] = [
    ['rougness', 0.4, /^TypeError: material: no field rougness: one of color, /],
    ['roughness', '0.4', /^TypeError: material\.roughness: must be a finite number, got 0\.4$/],
    ['roughness', Number.NaN, /material\.roughness: must be a finite number/],
    ['transparent', 1, /material\.transparent: must be a boolean/],
    ['side', 'both', /material\.side: must be one of 'front', 'back', 'double', got both/],
    ['color', 'not a colour', /material\.color: must be a colour/],
    ['color', [1, -1, 0], /material\.color: must be a colour/],
    ['color', 0.5, /material\.color: must be a colour/],
    ['color', Number.NaN, /material\.color: must be a colour/],
    ['color', 0x1ffffff, /material\.color: must be a colour/],
    [
      'translucentShadowDensityScale',
      -1,
      /translucentShadowDensityScale: must be a finite number of at least 0/,
    ],
    ['roughness', null, /material\.roughness: is never unset/],
    [
      'translucentMultipleScatteringExtinction',
      [1, 0.5],
      /translucentMultipleScatteringExtinction: must be 3 finite numbers, got 1,0\.5$/,
    ],
  ]
  for (const [name, value, message] of refused)
    assert.throws(() => byName.set(made, name, value), message, name)
  assert.throws(() => byName.get(made, String('rougness')), /no field rougness/)
  // Its member refuses what is no colour with the very TypeError: `0.5` is no grey.
  for (const value of [0.5, Number.NaN, -1])
    assert.throws(
      () => Object.assign(made, { color: value }),
      new RegExp(
        `^TypeError: material\\.color: must be a colour: .+, got ${String(value).replace('.', '\\.')}$`,
      ),
    )
  assert.deepEqual([made.roughness, made.color.toArray(), made.side], [1, [1, 1, 1], 'front'])
  assert.deepEqual([made.version, told.writes], [0, 0], 'nothing written')
})

test('anything but a material, a light or a mesh is refused by name, a world sent to its own calls', () => {
  const others: unknown[] = [{ roughness: 1 }, null, 'material', new Color(), [1, 2, 3]]
  for (const other of others) {
    const target = other as FieldTarget
    assert.throws(() => byName.set(target, 'roughness', 0.4), /^TypeError: fields: a material, /)
    assert.throws(() => byName.get(target, 'roughness'), /Fields\.settings and Fields\.physics$/)
  }
  assert.deepEqual(others[0], { roughness: 1 }, 'nothing written')
})

test('a material number held to its rule is refused at the call, by name as by its member: a volume’s extinction, a shadow’s density', () => {
  for (const field of ['extinction', 'translucentShadowDensityScale']) {
    const made = material.volume()
    // One refusal, its owner named: the TypeError of `Fields.set`, whichever way it is written.
    const refusal = new RegExp(
      `^TypeError: material\\.${field}: must be a finite number of at least 0, got -1$`,
    )
    assert.throws(() => byName.set(made, field, -1), refusal)
    assert.throws(() => Object.assign(made, { [field]: -1 }), refusal)
    assert.deepEqual([made.volumeOutputs().extinction, made.version], [0, 0], 'nothing written')
  }
})

test('a shadow number its member leaves unset reads back null by name, and is written back: a form writes what it read', () => {
  const made = material.meshStandard()
  for (const field of ['translucentShadowDensityScale', 'translucentBackscatteringExponent']) {
    Object.assign(made, { [field]: undefined })
    assert.equal(byName.get(made, field), null, `${field} unset by its member`)
    byName.set(made, field, byName.get(made, field))
    byName.set(made, field, 2)
    byName.set(made, field, null)
    assert.equal(
      (made as unknown as Record<string, unknown>)[field],
      undefined,
      `${field} unset by name`,
    )
  }
})

test('a light’s and a mesh’s fields by name are their members’ writes, refused by name', () => {
  const [typed, named] = [light.point(), light.point()]
  typed.intensity = 8
  byName.set(named, 'intensity', 8)
  typed.color.set('#ff0000')
  byName.set(named, 'color', '#ff0000')
  assert.deepEqual(
    [named.intensity, named.color.toArray(), byName.get(named, 'color')],
    [typed.intensity, typed.color.toArray(), typed.color.toArray()],
  )
  assert.throws(() => byName.set(named, String('intensty'), 8), /^TypeError: light: no field/)
  assert.throws(
    () => byName.set(named, 'castShadow', 'yes' as never),
    /light\.castShadow: must be a boolean/,
  )
  const mesh = new Mesh(geometry.box(1, 1, 1), material.meshStandard())
  byName.set(mesh, 'castShadow', false)
  byName.set(mesh, 'visible', false)
  assert.deepEqual([mesh.castShadow, byName.get(mesh, 'visible')], [false, false])
  assert.throws(() => byName.set(mesh, String('visibel'), true), /^TypeError: mesh: no field/)
})

test('a literal name and its value are checked by TypeScript, a name read at run time by the engine', () => {
  const { made } = heard()
  const rough: number = byName.get(made, 'roughness')
  const tint: [number, number, number] = byName.get(made, 'color')
  assert.deepEqual([rough, tint], [1, [1, 1, 1]])
  // @ts-expect-error -- no field of that name
  assert.throws(() => byName.set(made, 'rougness', 0.4))
  // @ts-expect-error -- a number field takes no word
  assert.throws(() => byName.set(made, 'roughness', 'smooth'))
  // @ts-expect-error -- a field never unset takes no null
  assert.throws(() => byName.set(made, 'roughness', null))
  // @ts-expect-error -- a light has no such field
  assert.throws(() => byName.set(light.point(), 'roughness', 1))
  const read: Record<string, unknown> = JSON.parse('{"field":"metalness","value":1}')
  byName.set(made, String(read.field), read.value)
  assert.equal(made.metalness, 1)
})

test('a list written by name is the material’s own: the caller’s array and the one read are copies', () => {
  const { made, told } = heard()
  const given = [1, 0.5, 0.25]
  byName.set(made, 'translucentMultipleScatteringExtinction', given)
  const writes = told.writes
  given[0] = 9
  const read = byName.get(made, 'translucentMultipleScatteringExtinction') as number[]
  read[1] = 9
  assert.deepEqual(made.translucentMultipleScatteringExtinction, [1, 0.5, 0.25])
  assert.equal(told.writes, writes, 'nothing written behind the material')
})

test('what a light or a mesh derives is only read: its type is no field by name', () => {
  assert.throws(() => byName.set(light.point(), String('type'), 'x'), /^TypeError: light: no field/)
  const mesh = new Mesh(geometry.box(1, 1, 1), material.meshStandard())
  assert.throws(() => byName.set(mesh, String('type'), 'Points'), /^TypeError: mesh: no field/)
  assert.equal(mesh.type, 'Mesh')
})

test('the last write wins, typed or by name, in either order: every write by name is immediate', () => {
  const paint = material.meshStandard()
  const lamp = light.point()
  const mesh = new Mesh(geometry.box(1, 1, 1), paint)
  byName.set(paint, 'roughness', 0.2)
  paint.roughness = 0.7
  byName.set(lamp, 'intensity', 3)
  lamp.intensity = 5
  byName.set(mesh, 'castShadow', false)
  mesh.castShadow = true
  assert.deepEqual([paint.roughness, lamp.intensity, mesh.castShadow], [0.7, 5, true], 'typed last')
  paint.color.set('#00ff00')
  byName.set(paint, 'color', '#ff0000')
  lamp.intensity = 9
  byName.set(lamp, 'intensity', 2)
  mesh.visible = false
  byName.set(mesh, 'visible', true)
  assert.deepEqual(
    [byName.get(paint, 'color'), lamp.intensity, mesh.visible],
    [[1, 0, 0], 2, true],
    'by name last',
  )
})

test('a field read by name is one set takes back, on a fresh object of every kind', () => {
  const makers = { ...material, ...light } as Record<string, unknown>
  const made: [string, FieldTarget][] = [
    ['Mesh', new Mesh(geometry.box(1, 1, 1), material.meshStandard())],
  ]
  // Each kind its maker makes of nothing: a graph's or a decal's needs what it is made of.
  for (const [kind, make] of Object.entries(makers)) {
    if (typeof make !== 'function') continue
    try {
      made.push([kind, (make as () => never)()])
    } catch {
      continue
    }
  }
  const refused: string[] = []
  for (const [kind, object] of made) {
    const type = 'isMaterial' in object ? 'Material' : 'isLight' in object ? 'Light' : 'Mesh'
    for (const field of Object.keys(FIELD_KINDS[type]))
      try {
        byName.set(object, field, byName.get(object, field))
      } catch (error) {
        refused.push(`${kind}.${field}: ${(error as Error).message}`)
      }
  }
  assert.ok(made.length > 20, 'every kind made')
  assert.deepEqual(refused, [])
})
