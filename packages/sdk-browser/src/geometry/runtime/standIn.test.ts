import test from 'node:test'
import assert from 'node:assert/strict'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { drawnTriangles } from '../../../../sdk-core/src/world/geometry/drawn.ts'
import { standInOf } from './standIn.ts'

// A large mesh's stand-in (`standIn.ts`) is shown while its own cut is on its way: far fewer
// triangles, and no vertex of it farther from one of the mesh than the error it says (#1677).

test('a stand-in keeps the shape within its error, with far fewer triangles', () => {
  const drawn = drawnTriangles(geometry.sphere(2, 128, 64), 'triangles')!
  const shown = standInOf(drawn, 12)!
  assert.ok(shown.drawn.indices.length * 8 < drawn.indices.length, 'far fewer triangles')
  assert.ok(Math.abs(shown.error - (4 / 12) * Math.sqrt(3)) < 1e-6, `error ${shown.error}`)
  const { positions } = shown.drawn
  for (let v = 0; v < positions.length; v += 3) {
    let nearest = Infinity
    for (let w = 0; w < drawn.positions.length; w += 3)
      nearest = Math.min(
        nearest,
        Math.hypot(
          positions[v] - drawn.positions[w],
          positions[v + 1] - drawn.positions[w + 1],
          positions[v + 2] - drawn.positions[w + 2],
        ),
      )
    assert.ok(nearest <= shown.error, `a vertex ${nearest} away`)
  }
  for (let v = 0; v < shown.drawn.normals.length; v += 3) {
    const [x, y, z] = shown.drawn.normals.subarray(v, v + 3)
    assert.ok(Math.abs(Math.hypot(x, y, z) - 1) < 1e-5, 'unit normals')
  }
  assert.equal(shown.drawn.uvs!.length / 2, positions.length / 3, 'a texture coordinate a vertex')
  for (const corner of shown.drawn.indices) assert.ok(corner < positions.length / 3)
})

test('a mesh with no extent, or none left once its cells meet, has no stand-in', () => {
  const point = {
    positions: new Float32Array(9).fill(1),
    normals: new Float32Array(0),
    uvs: null,
    colors: null,
    indices: new Uint32Array([0, 1, 2]),
  }
  assert.equal(standInOf(point), undefined)
  const tiny = { ...point, positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1e-6, 0]) }
  assert.equal(standInOf(tiny), undefined)
})
