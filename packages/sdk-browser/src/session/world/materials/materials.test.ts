import '../../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import { Texture } from '../../../../../sdk-core/src/world/texture/texture.ts'
import { Vector2 } from '../../../../../sdk-core/src/world/math/vector2.ts'
import type { DrawnTriangles } from '../../../../../sdk-core/src/world/geometry/drawn.ts'
import { createWorldMaterials } from './materials.ts'
import { variantPlain } from '../../../geometry/pages/surfaceVariant.ts'

// A material written every frame on a value — a pulsing lamp, a colour picker — keeps its
// entry, so its wearers keep their batch and the session is never opened again for it.
test('600 frames of a live emissive intensity repaint one entry in place', () => {
  const table = createWorldMaterials()
  const lamp = material.meshStandard({ color: 0xffffff, emissive: 0xffaa00 })
  const entry = table.entryOf(lamp)
  for (let frame = 0; frame < 600; frame++) {
    lamp.emissiveIntensity = 1.5 + Math.sin(frame)
    assert.equal(table.entryOf(lamp), entry, `frame ${frame} keeps the entry`)
    assert.deepEqual(table.takeRepainted(), [{ entry, values: true }])
    assert.equal(entry.material.emissiveIntensity, lamp.emissiveIntensity, 'the value follows')
  }
  lamp.color.set(0x00ff00)
  table.entryOf(lamp)
  assert.deepEqual(entry.material.color.toArray(), lamp.color.toArray())
})

test('a shared or restructured entry is copied on write, a blended one alone repainted', () => {
  const table = createWorldMaterials()
  const a = material.meshStandard(),
    b = material.meshStandard()
  const shared = table.entryOf(a)
  assert.equal(table.entryOf(b), shared, 'identical parameters fold')
  a.roughness = 0.2
  const own = table.entryOf(a)
  assert.notEqual(own, shared, 'the other wearer keeps what it saw')
  assert.equal(shared.material.roughness, 1)
  a.roughness = 0.3
  assert.equal(table.entryOf(a), own, 'alone now, the entry is repainted')
  a.side = 'double'
  assert.notEqual(table.entryOf(a), own, 'a raster field is not a value')
  table.takeRepainted()
  // A blended pass reads its values from the surface's record, as an opaque one does.
  const glass = material.meshStandard({ transparent: true, opacity: 0.5 })
  const pane = table.entryOf(glass)
  glass.opacity = 0.25
  glass.color.set(0xff0000)
  assert.equal(table.entryOf(glass), pane, 'a blended surface alone is repainted')
  assert.equal(pane.material.opacity, 0.25)
  assert.deepEqual(table.takeRepainted(), [{ entry: pane, values: true }])
  glass.transparent = false
  assert.notEqual(table.entryOf(glass), pane, 'leaving the blended pass is not a value')
})

// The blending mode decides the pass and the pipeline, so writing it opens the session again
// on a new entry; an additive surface is blended even when `transparent` is left false, and its
// values are repainted as any blended surface's.
test('a blending written at runtime is a new entry, and an additive one is repainted', () => {
  const table = createWorldMaterials()
  const spark = material.meshBasic({ color: 0xff8800 })
  const plain = table.entryOf(spark)
  spark.blending = 'additive'
  const glow = table.entryOf(spark)
  assert.notEqual(glow, plain, 'the mode is not a value: copied on write')
  assert.equal(glow.material.blending, 'additive')
  spark.color.set(0x00ff00)
  assert.equal(table.entryOf(spark), glow, 'its colour is a value')
  assert.deepEqual(table.takeRepainted(), [{ entry: glow, values: true }])
})

// A replaced vector kept its listener, so a write to it still repainted the texture.
test('a replaced placement vector is let go, and writing the same one back moves nothing', () => {
  const map = new Texture({ width: 2, height: 2 })
  const old = map.repeat
  const next = new Vector2(2, 2)
  map.repeat = next
  const placement = map.placement
  old.set(8, 8)
  assert.equal(map.placement, placement, 'the old vector is no longer heard')
  map.repeat = next
  assert.equal(map.placement, placement, 'the same vector: no write')
  map.repeat.set(3, 3)
  assert.equal(map.placement, placement + 1, 'the new vector is')
})

// A dashed line's dash, gap and scale are values: written at run time, they repaint its
// entry in place; a mesh material's copy never gains a dash it did not hold: every material holds
// every field from the start, one it never writes unset.
test('a dash, a gap or a scale written at run time repaints the entry in place', () => {
  const table = createWorldMaterials()
  const ink = material.lineDashed({ dashSize: 0.3, gapSize: 0.2 })
  const entry = table.entryOf(ink)
  for (const [field, value] of [
    ['dashSize', 0.5],
    ['gapSize', 0.1],
    ['scale', 2],
  ] as const) {
    ink[field] = value
    assert.equal(table.entryOf(ink), entry, field)
    assert.deepEqual(table.takeRepainted(), [{ entry, values: true }])
    assert.equal(entry.material[field], value)
  }
  // A repaint writes the values the material holds: none of a field both leave unset.
  let heard = 0
  entry.material._listeners.subscribe(() => void heard++)
  ink.gapSize = 0.25
  table.entryOf(ink)
  const held = Object.values(ink).filter((value) => value !== undefined).length
  assert.ok(heard > 0 && heard <= held, `${heard} writes of ${held} held`)
  const paint = material.meshStandard()
  const painted = table.entryOf(paint)
  paint.roughness = 0.4
  assert.equal(table.entryOf(paint), painted)
  assert.equal(painted.material.dashSize, undefined)
})

const triangle = (colors: boolean): DrawnTriangles => ({
  positions: new Float32Array(9),
  normals: new Float32Array(9),
  uvs: null,
  colors: colors ? new Float32Array(12).fill(0.5) : null,
  indices: new Uint32Array([0, 1, 2]),
})

// The material decides, through `material.vertexColors`; a geometry's `color` attribute alone
// tints nothing, and a geometry without one has nothing to tint by.
test('a world surface tints by vertex colours only when its material asks', () => {
  const surface = (vertexColors: boolean, colors: boolean) => {
    const table = createWorldMaterials()
    const entry = table.entryOf(material.meshStandard({ color: 0xffffff, vertexColors }))
    return table.surfaceOf(entry, triangle(colors), false).vertexColors
  }
  assert.equal(surface(false, true), false, 'coloured geometry, material says no')
  assert.equal(surface(true, true), true, 'coloured geometry, material says yes')
  assert.equal(surface(true, false), false, 'no colour to tint by')
  assert.equal(surface(false, false), false)
})

// A graph that reads the vertex colour has its geometry's colours carried, whatever its material's
// switch says.
test('a surface whose graph reads the vertex colour carries the colours its geometry has', () => {
  const surface = (reads: boolean, colors: boolean) => {
    const g = material.graph('surface')
    g.output('baseColor', reads ? g.channel(g.vertexColor(), 'rgb') : g.constant(1, 1, 1))
    const table = createWorldMaterials()
    const entry = table.entryOf(material.meshStandard({ graph: g }))
    return table.surfaceOf(entry, triangle(colors), false).vertexColors
  }
  assert.equal(surface(true, true), true, 'the graph reads them, the geometry has them')
  assert.equal(surface(true, false), false, 'no colour to carry')
  assert.equal(surface(false, true), false, 'the graph reads none, the material asks none')
})

test('one material worn with and without colours gets one surface per case, both repainted', () => {
  const table = createWorldMaterials()
  const paint = material.meshStandard({ color: 0x3c8ce0, vertexColors: true })
  const entry = table.entryOf(paint)
  const [a, b, c] = [true, false, true].map((colors) =>
    table.surfaceOf(entry, triangle(colors), false),
  )
  assert.equal(a, c, 'the coloured surface is shared')
  assert.notEqual(a, b)
  assert.equal(variantPlain(a), b, 'the coloured one is the plain one’s variant: one table record')
  assert.equal(table.surfaceOf(entry, triangle(true), true) === a, false, 'a cloth is its own')
  const versions = [a, b].map((surface) => surface.version)
  paint.color.set(0xff0000)
  table.entryOf(paint)
  const refreshed: boolean[] = []
  table.repaint(table.takeRepainted(), (values) => void refreshed.push(values))
  assert.deepEqual(refreshed, [true], 'the session reads them again once')
  for (const [i, surface] of [a, b].entries()) assert.ok(surface.version > versions[i]!)
})

test('the surfaces of an entry the table drops are given back', () => {
  const table = createWorldMaterials()
  const kept = table.entryOf(material.meshStandard({ color: 0x111111 })),
    dropped = table.entryOf(material.meshStandard({ color: 0x222222, vertexColors: true }))
  let given = 0
  for (const colors of [false, true])
    table.surfaceOf(dropped, triangle(colors), false).released.add(() => given++)
  table.surfaceOf(kept, triangle(false), false)
  table.keep(new Set([kept]))
  assert.equal(given, 2, 'the plain surface and its variant')
  assert.equal(kept.surfaces.length > 0, true)
  assert.equal(dropped.surfaces.length, 0)
})

// An entry's surfaces are kept by reading rank: a line's leaves the faces' ranks empty, and the
// world's end gives back what it holds all the same.
test('a world that drew lines gives their surfaces back at its end', () => {
  const table = createWorldMaterials()
  const entry = table.entryOf(material.line({ color: 0x3c8ce0 }))
  let given = 0
  table.surfaceOf(entry, { ...triangle(false), lines: true }, false).released.add(() => given++)
  table.dispose()
  assert.equal(given, 1)
})
