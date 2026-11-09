// What a spline mesh lays from its source: what it cannot lay refused by name, nothing laid;
// another source laid in every segment, which wears its material and fields; a copy of the spline
// laying segments of its own.
import test from 'node:test'
import assert from 'node:assert/strict'
import { SplineMesh } from './splineMesh.ts'
import { listOf, near, roadTile } from './spline.fixture.ts'
import { Geometry } from '../geometry/geometry.ts'
import { Mesh } from '../object/mesh.ts'
import { material } from '../material/index.ts'
import { geometry } from '../geometry/index.ts'
import { object } from '../object/index.ts'

test('what a spline mesh cannot lay is refused by name, nothing laid', () => {
  const tile = roadTile()
  const refusals: [() => unknown, ErrorConstructor][] = [
    [() => new SplineMesh(tile, { points: [{ position: [0, Number.NaN, 0] }] }), RangeError],
    [() => new SplineMesh(tile, { points: [{ position: [0, 0, 0], width: 0 }] }), RangeError],
    [() => new SplineMesh(tile, { points: [{ position: [0, 0, 0], roll: Infinity }] }), RangeError],
    [
      () => new SplineMesh(tile, { points: [{ position: [0, 0, 0], tangent: [1, 2] as never }] }),
      RangeError,
    ],
    [() => new SplineMesh(tile, { points: {} as never }), TypeError],
    [() => new SplineMesh(object.points(geometry.box(1, 1, 1))), TypeError],
    [() => new SplineMesh(new Mesh(geometry.box(1, 1, 1), {} as never)), TypeError],
    [
      () =>
        new SplineMesh(new Mesh(geometry.plane(1, 1), material.meshBasic()), { forwardAxis: 'z' }),
      RangeError,
    ],
    [() => new SplineMesh(new Mesh(new Geometry(), material.meshBasic())), RangeError],
  ]
  const skinned = Object.assign(roadTile(), { skeleton: {} as never })
  const morphed = roadTile()
  morphed.geometry.morphAttributes.position = [morphed.geometry.attributes.position]
  refusals.push(
    [() => new SplineMesh(skinned), TypeError],
    [() => new SplineMesh(morphed), TypeError],
  )
  for (const [lay, kind] of refusals) assert.throws(lay, kind)
  // Refused by their own checks, which name what is wrong.
  assert.throws(() => new SplineMesh(tile, { upAxis: 'w' as never }), {
    name: 'RangeError',
    message: /axes are/,
  })
  assert.throws(() => new SplineMesh(tile, { ground: {} as never }), {
    name: 'TypeError',
    message: /heightAt/,
  })
  const spline = new SplineMesh(tile, {
    points: [{ position: [0, 0, 0] }, { position: [4, 0, 0] }],
  })
  assert.throws(() => spline.setPoint(2, { position: [1, 1, 1] }), RangeError)
  assert.throws(() => (spline.forwardAxis = 'y'), RangeError)
  assert.equal(spline.forwardAxis, 'x', 'a refused axis is not kept')
  assert.equal(spline.segments.length, 1)
})

test('another source is laid in every segment, which wears its material and fields', () => {
  const spline = new SplineMesh(roadTile(), {
    points: [{ position: [0, 0, 0] }, { position: [4, 0, 0] }],
  })
  const [segment] = spline.segments
  const plank = new Mesh(geometry.box(2, 0.1, 1), material.meshStandard({ color: 0x884422 }))
  plank.castShadow = false
  spline.source = plank
  assert.ok(spline.segments[0] === segment, 'the same mesh, laid again')
  assert.ok(segment.material === plank.material, "the new source's material")
  assert.equal(segment.castShadow, false)
  assert.equal(
    segment.geometry.attributes.position.count,
    2 * plank.geometry.attributes.position.count,
  )
  near(
    listOf(segment).slice(0, 3),
    listOf(plank)
      .slice(0, 3)
      .map((x, i) => (i ? x : x + 1)),
    1e-5,
  )
})

test('a copy lays its own segments, never copies of the original', () => {
  const spline = new SplineMesh(roadTile(), {
    points: [{ position: [0, 0, 0] }, { position: [4, 0, 2] }, { position: [9, 1, 0] }],
    tile: false,
  })
  const copy = spline.clone()
  assert.equal(copy.children.length, 2)
  assert.equal(copy.tile, false)
  copy.segments.forEach((mesh, k) => {
    assert.ok(mesh.geometry !== spline.segments[k].geometry, `segment ${k}: its own geometry`)
    near(listOf(mesh), listOf(spline.segments[k]), 0, `segment ${k}`)
  })
})
