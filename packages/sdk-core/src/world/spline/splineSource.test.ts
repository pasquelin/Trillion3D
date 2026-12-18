// What a spline mesh lays from its source: what it cannot lay refused by name, nothing laid;
// another source laid in every segment, which wears its material and fields; a copy of the spline
// laying segments of its own.
import test from 'node:test'
import assert from 'node:assert/strict'
import { SplineMesh } from './splineMesh.ts'
import { listOf, near, road, roadTile } from './spline.fixture.ts'
import { Geometry } from '../geometry/geometry.ts'
import { BufferAttribute } from '../buffer/attribute.ts'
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

/** A source of two triangles on four positions, one unit along x, its index `index`. */
const quad = (index: number[]) =>
  new Geometry()
    .setAttribute(
      'position',
      new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 1]), 3),
    )
    .setIndex(index)

/** The index of the one segment a spline one unit along x lays of `source`. */
const laidIndex = (source: Geometry) =>
  new SplineMesh(new Mesh(source, material.meshBasic()), { points: road(2, 1) }).segments[0]!
    .geometry.index!.array

// A source is laid from its whole triangles, and with material runs from the corners its runs cover:
// a corner past them is never read and refuses nothing; one they cover is read and refuses the source.
for (const [title, source, message] of [
  [
    'a source triangle naming a vertex past its positions is refused by name, nothing laid',
    () => quad([0, 2, 1, 1, 3, 4, 1, 2, 3, 1, 4, 0]),
    /names no vertex of its 4 positions in 2 of its 4 triangles/,
  ],
  [
    'a source corner naming a missing vertex in a material run is refused by name, nothing laid',
    () => quad([0, 2, 1, 1, 2, 7]).addGroup(3, 3, 0),
    /names no vertex of its 4 positions in 1 of its 3 corners/,
  ],
] as const)
  test(title, () => {
    assert.throws(() => laidIndex(source()), { name: 'TypeError', message })
  })

for (const [title, source, whole] of [
  [
    'a source corner naming a missing vertex past its last whole triangle is laid without it',
    () => quad([0, 2, 1, 1, 2, 3, 4]),
    () => quad([0, 2, 1, 1, 2, 3]),
  ],
  [
    'a source corner naming a missing vertex outside every material run is laid without it',
    () => quad([0, 2, 1, 1, 2, 7]).addGroup(0, 3, 0),
    () => quad([0, 2, 1, 1, 2, 3]).addGroup(0, 3, 0),
  ],
] as const)
  test(title, () => {
    assert.deepEqual(laidIndex(source()), laidIndex(whole()))
  })

// A material run covers the corners the drawing reads of its range (`cornerSpan`): one starting
// before the first corner reads from the first, never a corner that is not there.
test('a material run starting before the first corner lays the triangles from the first', () => {
  const source = quad([0, 2, 1, 1, 2, 3]).addGroup(-3, 3, 0).addGroup(3, 3, 1)
  assert.deepEqual(Array.from(laidIndex(source)), [0, 2, 1, 1, 2, 3])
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
