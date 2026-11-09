// A graph that reads the vertex colour has its geometry's colours carried, whatever its material's
// switch says.
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import type { DrawnTriangles } from '../../../../../sdk-core/src/world/geometry/drawn.ts'
import { createWorldMaterials } from './materials.ts'

const triangle = (colors: boolean): DrawnTriangles => ({
  positions: new Float32Array(9),
  normals: new Float32Array(9),
  uvs: null,
  colors: colors ? new Float32Array(12).fill(0.5) : null,
  indices: new Uint32Array([0, 1, 2]),
})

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
