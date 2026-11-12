// What a write of a world material repaints in place (`repaint.ts`): a texture's sampling,
// placement or picture repaints its entry with no value, and declares no surface again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import { Vector2 } from '../../../../sdk-core/src/world/math/vector2.ts'
import { createWorldMaterials } from './materials/materials.ts'
import { materialKey } from './repaint.ts'
import { hostSurface } from './materials/surface.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { lines } from '../../api/helperLines.ts'
import { FIELD_RANGES } from '../../../../sdk-core/src/world/fields/fieldRanges.ts'

// A map's sampling or placement written after the entry was made repaints the entry, whose
// surfaces read the texture record itself; a new vector for the offset is heard like the one it
// replaced. Neither moves the texture's version: nothing is sent again.
test('a map’s sampling or placement repaints its entry, a new offset vector heard too', () => {
  const table = createWorldMaterials()
  const map = new Texture({ width: 2, height: 2 })
  const paint = material.meshStandard({ map })
  const entry = table.entryOf(paint)
  const writes: [() => unknown, 'sampling' | 'placement'][] = [
    [() => map.offset.set(0.5, 0), 'placement'],
    [() => (map.rotation = 1), 'placement'],
    [() => (map.wrapS = 'repeat'), 'sampling'],
    [() => (map.minFilter = 'nearest'), 'sampling'],
    [() => (map.offset = new Vector2(0.25, 0)), 'placement'],
    [() => map.offset.set(0.75, 0), 'placement'],
  ]
  for (const [write, counter] of writes) {
    const count = map[counter],
      version = map.version
    write()
    assert.equal(map[counter], count + 1, `${write}: counted as ${counter}`)
    assert.equal(map.version, version, 'no picture to send')
    assert.equal(table.entryOf(paint), entry, 'the entry kept')
    assert.deepEqual(
      table.takeRepainted(),
      [{ entry, values: false }],
      `${write}: repainted, no value`,
    )
  }
})

// A video's frame moves the picture alone: the surfaces hold the texture record, which journals
// its own write, so none is declared again; the session still checks the picture fits.
test('a picture alone declares no surface again, and the session reads it with no value', () => {
  const table = createWorldMaterials()
  const map = new Texture({ width: 2, height: 2 })
  const paint = material.meshStandard({ map })
  const entry = table.entryOf(paint)
  const surface = (entry.surfaces[0] = hostSurface(entry.material)),
    version = surface.version
  map.needsUpdate = true
  assert.equal(table.entryOf(paint), entry)
  const refreshed: boolean[] = []
  table.repaint(table.takeRepainted(), (values) => void refreshed.push(values))
  assert.deepEqual(refreshed, [false], 'read again, no value')
  assert.equal(surface.version, version, 'the surface is not declared again')
})

test('a material’s key names the fields it holds, none it leaves unset: every material holds every field from the start', () => {
  const [paint, physical] = [material.meshStandard({ roughness: 0.5 }), material.meshPhysical()]
  for (const made of [paint, physical]) assert.doesNotMatch(materialKey(made), /=undefined/)
  assert.match(materialKey(paint), /roughness=0\.5/)
  assert.match(materialKey(physical), /ior=1\.5/)
})

test('a material made with a field of none is keyed as one made without it: one entry, nothing saved of it', () => {
  const none = null as never
  const pairs = [
    [material.meshPhysical({ physics: none }), material.meshPhysical()],
    [material.meshPhysical({ ior: none, sheenColor: none }), material.meshPhysical()],
    [material.shadow({ opacity: none, color: none }), material.shadow()],
  ]
  for (const [made, bare] of pairs) assert.equal(materialKey(made), materialKey(bare))
})

test('a repaint checks none of the values it writes: each was checked when the page wrote it', () => {
  // The bounds of a shadow's density, which each check of the field reads once (`settingFits`):
  // each read counted.
  const rule = FIELD_RANGES.Material[0]!.translucentShadowDensityScale! as {
    range: readonly [number, number]
  }
  const bounds = rule.range
  let checks = 0
  Object.defineProperty(rule, 'range', {
    configurable: true,
    enumerable: true,
    get: () => (checks++, bounds),
  })
  try {
    const table = createWorldMaterials()
    const ink = material.lineDashed({ dashSize: 0.3 })
    const entry = table.entryOf(ink)
    const extinction: [number, number, number] = [1, 0.8, 0.6]
    ink.translucentShadowDensityScale = 2
    ink.translucentMultipleScatteringExtinction = extinction
    const written = checks
    assert.ok(written > 0, 'the page’s write is checked')
    // A list is held as a copy, as a write by name and a maker hold it (`checkValue`): the page's
    // own list written in place after is no write of the material, and never reaches its entry.
    extinction[1] = Number.NaN
    for (const dashSize of [0.4, 0.5, 0.6]) {
      ink.dashSize = dashSize
      assert.equal(table.entryOf(ink), entry, 'repainted in place')
    }
    assert.equal(checks, written, 'three repaints checked nothing')
    assert.deepEqual(entry.material.translucentMultipleScatteringExtinction, [1, 0.8, 0.6])
    assert.deepEqual(
      [entry.material.translucentShadowDensityScale, entry.material.dashSize],
      [2, 0.6],
    )
  } finally {
    Object.defineProperty(rule, 'range', {
      configurable: true,
      enumerable: true,
      writable: true,
      value: bounds,
    })
  }
})

test('a material made of its kind alone starts from the values of its kind, keyed as its member makes it', () => {
  const shape = geometry.box(1, 1, 1)
  const points = object.points(shape).material as Material
  const pairs: [Material, Material][] = [
    [points, material.points()],
    [object.line(shape).material as Material, material.line()],
    [object.lineSegments(shape).material as Material, material.line()],
    [lines([0, 0, 0, 1, 0, 0], 0xff0000).material as Material, material.line({ color: 0xff0000 })],
    [new Material('meshPhysical'), material.meshPhysical()],
    [new Material('shadow'), material.shadow()],
  ]
  for (const [made, member] of pairs)
    assert.equal(materialKey(made), materialKey(member), made.kind)
  assert.deepEqual([points.size, points.sizeAttenuation], [1, true])
})

test('a map of none is keyed as no map: made with none, made bare and written none are one material', () => {
  const written = material.meshStandard({ map: new Texture({ width: 2, height: 2 }) })
  written.map = null
  const bare = materialKey(material.meshStandard())
  assert.equal(materialKey(material.meshStandard({ map: null })), bare, 'made with none')
  assert.equal(materialKey(written), bare, 'written none')
  assert.equal(Object.hasOwn(material.meshStandard({ map: null }), 'map'), false, 'none held')
})
