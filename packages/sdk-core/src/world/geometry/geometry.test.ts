import test from 'node:test'
import assert from 'node:assert/strict'
import { Geometry } from './geometry.ts'
import { withRecipe } from './builder.ts'
import { drawnTriangles } from './drawn.ts'
import { pastTheLast } from './corners.fixture.ts'
import { edges, wireframe } from './lines.ts'
import {
  BufferAttribute,
  InterleavedBuffer,
  InterleavedBufferAttribute,
} from '../buffer/attribute.ts'
import { HALF_PI } from '../../../../math/src/constants.ts'

const box = (g: Geometry) => [...g.boundingBox!.min.toArray(), ...g.boundingBox!.max.toArray()]

// A normal, uv or colour list a world geometry owns has always been drawn and turned as its
// stored numbers, a normalised integer unscaled; a host geometry's (a quantized glTF's) at its value.
const triangle = () => new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3)
const normalised = (array: Int8Array | Uint8Array | Int16Array | Uint16Array, itemSize: number) =>
  new BufferAttribute(array, itemSize, true)
type Owner = Geometry['_owner']
/** An empty geometry built by `owner`, as its maker marks it. */
const owned = (owner: Owner) => Object.assign(new Geometry(), { _owner: owner })

test('a copied geometry keeps every value it held: lists, morphs, groups, range, data, bounds', () => {
  const g = new Geometry()
    .setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 2, 0]), 3))
    .setIndex([0, 1, 2])
  g.addGroup(0, 3, 1)
  g.name = 'tri'
  g.morphAttributes.position = [new BufferAttribute(new Float32Array(9).fill(1), 3)]
  g.morphTargetsRelative = true
  g.drawRange = { start: 0, count: 3 }
  g.userData = { tag: { deep: 1 } }
  g.computeBoundingBox()
  g.computeBoundingSphere()
  withRecipe(g, 'triangle', [1])
  const copy = g.clone()
  assert.equal(copy.name, 'tri')
  assert.deepEqual(
    Array.from(copy.attributes.position.array),
    Array.from(g.attributes.position.array),
  )
  assert.notEqual(copy.attributes.position.array, g.attributes.position.array, 'owns its buffer')
  assert.deepEqual(Array.from(copy.index!.array), [0, 1, 2])
  assert.deepEqual(copy.groups, [{ start: 0, count: 3, materialIndex: 1 }])
  assert.deepEqual(Array.from(copy.morphAttributes.position[0].array), Array(9).fill(1))
  assert.equal(copy.morphTargetsRelative, true)
  assert.deepEqual(copy.drawRange, { start: 0, count: 3 })
  assert.deepEqual(copy.userData, { tag: { deep: 1 } })
  assert.notEqual(copy.userData.tag, g.userData.tag)
  assert.deepEqual(box(copy), box(g))
  assert.equal(copy.boundingSphere!.radius, g.boundingSphere!.radius)
  assert.deepEqual(copy.recipe, { type: 'triangle', args: [1] })
  assert.equal(owned('host').setIndex([0]).toNonIndexed()._owner, 'host', 'keeps its owner')
  assert.equal(owned('host').clone()._owner, 'host', 'a copy keeps its owner')
})

// A position is read at the value it stands for by every owner and on every path — drawn,
// bounded, edged, moved, given normals: a normalised integer scaled back, a two-wide one at z = 0.
test('a normalised position is bounded and drawn at its value, an interleaved one through its stride', () => {
  const stored = new Int16Array([0, 0, 0, 32767, 0, 0, 0, 16384, 0]),
    half = 16384 / 32767
  const normalised = new Geometry().setAttribute('position', new BufferAttribute(stored, 3, true))
  normalised.computeBoundingBox()
  normalised.computeBoundingSphere()
  assert.deepEqual(box(normalised), [0, 0, 0, 1, half, 0])
  assert.equal(normalised.boundingSphere!.radius, Math.hypot(1 / 2, half / 2))
  const drawn = drawnTriangles(normalised, 'triangles')!.positions
  assert.deepEqual(Array.from(drawn), [0, 0, 0, 1, 0, 0, 0, Math.fround(half), 0])
  // Two vertices of six numbers: position then a colour the box must not read.
  const pack = new InterleavedBuffer(new Float32Array([1, 2, 3, 9, 9, 9, -1, -2, -3, 9, 9, 9]), 6)
  const interleaved = new Geometry().setAttribute(
    'position',
    new InterleavedBufferAttribute(pack, 3, 0),
  )
  interleaved.computeBoundingBox()
  assert.deepEqual(box(interleaved), [-1, -2, -3, 1, 2, 3])
})

test('a two-wide position lies at z = 0, a moved normalised one moves at its value', () => {
  const flat = new Geometry().setAttribute(
    'position',
    new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1]), 2),
  )
  const drawn = drawnTriangles(flat, 'triangles')!
  assert.deepEqual(Array.from(drawn.positions), [0, 0, 0, 1, 0, 0, 0, 1, 0])
  flat.computeBoundingBox()
  assert.deepEqual(box(flat), [0, 0, 0, 1, 1, 0])
  const normals = flat.computeVertexNormals().attributes.normal.array
  assert.deepEqual(Array.from(normals), [0, 0, 1, 0, 0, 1, 0, 0, 1])
  flat.translate(1, 0, 5)
  assert.deepEqual(Array.from(flat.attributes.position.array), [1, 0, 2, 0, 1, 1])
  const moved = new Geometry().setAttribute(
    'position',
    new BufferAttribute(new Int16Array([0, 2, 3]), 3, true),
  )
  moved.translate(0.5, 0, 0)
  assert.deepEqual(Array.from(moved.attributes.position.array), [16384, 2, 3])
})

test('a world geometry draws the normalised colour, normal and uv it owns as stored, a host one at their value', () => {
  const shaded = (owner: Owner) =>
    drawnTriangles(
      owned(owner)
        .setAttribute('position', triangle())
        .setAttribute('normal', normalised(new Int8Array([0, 0, 127, 0, 0, 127, 0, 0, -128]), 3))
        .setAttribute('uv', normalised(new Uint16Array([0, 0, 65535, 0, 0, 65535]), 2))
        .setAttribute('color', normalised(new Uint8Array([255, 0, 0, 0, 255, 0, 0, 0, 255]), 3)),
      'triangles',
    )!
  const world = shaded('world'),
    host = shaded('host')
  assert.deepEqual(Array.from(world.normals), [0, 0, 127, 0, 0, 127, 0, 0, -128])
  assert.deepEqual(Array.from(world.uvs!), [0, 0, 65535, 0, 0, 65535])
  assert.deepEqual(Array.from(world.colors!), [255, 0, 0, 1, 0, 255, 0, 1, 0, 0, 255, 1])
  assert.deepEqual(Array.from(host.normals), [0, 0, 1, 0, 0, 1, 0, 0, -1])
  assert.deepEqual(Array.from(host.uvs!), [0, 0, 1, 0, 0, 1])
  assert.deepEqual(Array.from(host.colors!), [1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 1])
})

test('a normalised position gives its edges at its value, whoever owns it', () => {
  const lines = (owner: Owner, of: typeof wireframe) =>
    Array.from(
      of(
        owned(owner).setAttribute(
          'position',
          normalised(new Int16Array([0, 0, 0, 32767, 0, 0, 0, 32767, 0]), 3),
        ),
      ).attributes.position.array,
    )
  const valued = [0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0]
  for (const owner of ['world', 'host'] as const)
    for (const read of [wireframe, edges]) assert.deepEqual(lines(owner, read), valued)
})

test('a world geometry turns a normalised normal it owns as stored, a host one and a view at their value', () => {
  const turned = (owner: Owner) => {
    const g = owned(owner)
      .setAttribute('position', triangle())
      .setAttribute('normal', normalised(new Int8Array([127, 0, 0, 0, 0, 127, 0, 0, 127]), 3))
    return Array.from(g.rotateZ(HALF_PI).attributes.normal.array)
  }
  // (127, 0, 0) turned is the unit (0, 1, 0): written as it is into a world list, normalised
  // into a host one.
  assert.deepEqual(turned('world'), [0, 1, 0, 0, 0, 1, 0, 0, 1])
  assert.deepEqual(turned('host'), [0, 127, 0, 0, 0, 127, 0, 0, 127])
  // A view of an interleaved buffer is turned at the value it stands for, written normalised.
  const pack = new InterleavedBuffer(new Int8Array([127, 0, 0, 0, 0, 127, 0, 0, 127]), 3)
  new Geometry()
    .setAttribute('position', triangle())
    .setAttribute('normal', new InterleavedBufferAttribute(pack, 3, 0, true))
    .rotateZ(HALF_PI)
  assert.deepEqual(Array.from(pack.array), [0, 127, 0, 0, 0, 127, 0, 0, 127])
})

test('a sphere reaches the farthest vertex from the centre of the box', () => {
  const g = new Geometry().setAttribute(
    'position',
    new BufferAttribute(new Float32Array([0, 1, 0, 2, 1, 0, 1, 0, 0, 1, 2, 0]), 3),
  )
  g.computeBoundingSphere()
  assert.deepEqual(g.boundingSphere!.center.toArray(), [1, 1, 0])
  assert.equal(g.boundingSphere!.radius, 1, "not the box's corner, √2")
})

test('a colour change keeps the bounds, a position change forgets them', () => {
  const g = new Geometry().setAttribute('position', new BufferAttribute(new Float32Array(9), 3))
  g.computeBoundingBox()
  g.setAttribute('color', new BufferAttribute(new Float32Array(9), 3))
  assert.ok(g.boundingBox, 'a colour does not move a vertex')
  g.attributes.position.needsUpdate = true
  assert.equal(g.boundingBox, null)
})

test('a given-back geometry runs each release hook once', () => {
  const g = new Geometry()
  let runs = 0
  g.released.add(() => runs++)
  g.dispose()
  g.dispose()
  assert.equal(runs, 1)
})

test('a relative morph target is bounded vertex by vertex, never box on box', () => {
  const geometry = new Geometry().setAttribute(
    'position',
    new BufferAttribute(new Float32Array([0, 0, 0, 10, 0, 0]), 3),
  )
  // Vertex 0 moves right by 5, vertex 1 stays: no vertex lands past x = 10, where the base box
  // plus the box of the deltas would reach 15.
  geometry.morphAttributes.position = [new BufferAttribute(new Float32Array([5, 0, 0, 0, 0, 0]), 3)]
  geometry.morphTargetsRelative = true
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()
  assert.deepEqual(box(geometry), [0, 0, 0, 10, 0, 0])
  assert.equal(geometry.boundingSphere!.radius, 5)
})

// A host's index may name a vertex past the positions: the triangle naming one adds nothing to the
// normals, as the drawing leaves it out.
test('a triangle naming a vertex past the positions adds nothing to the normals', () => {
  const normals = pastTheLast().computeVertexNormals().getAttribute('normal')!.array
  assert.deepEqual([...normals], [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0])
})

// A wireframe, an edge set or an unindexed copy is a new geometry read once from its source: one
// whose groups read name a vertex its positions do not hold is refused, not made without a word —
// the copy's every corner, the wireframe's and the edges' every whole triangle.
test('the wireframe, the edges and the unindexed copy of an index naming a missing vertex are refused', () => {
  const refused: [string, (g: Geometry) => unknown, string][] = [
    ['wireframe', wireframe, '2 triangles'],
    ['edges', edges, '2 triangles'],
    ['unindexed copy', (g) => g.toNonIndexed(), '6 corners'],
  ]
  for (const [name, read, of] of refused) {
    const message = new RegExp(`names no vertex of its 4 positions in 1 of its ${of}`)
    assert.throws(() => read(pastTheLast()), { name: 'TypeError', message }, name)
  }
})

// The wireframe and the edges read whole triangles: a corner past the last of them is read by
// neither, and refuses neither.
test('a corner naming a missing vertex past the last whole triangle refuses neither the wireframe nor the edges', () => {
  for (const lines of [wireframe, edges]) {
    const drawn = lines(pastTheLast().setIndex([0, 1, 2, 4])).getAttribute('position')!
    assert.equal(drawn.count, 6, `${lines.name}: the one triangle's three edges`)
  }
})

// A geometry does not know its primitive: its unindexed copy holds every corner of its index in
// order, a line's or a point's as a triangle's, and its draw range as it is.
test('the unindexed copy holds every corner of the index, in whole triangles or not', () => {
  const at = new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0])
  const g = new Geometry().setAttribute('position', new BufferAttribute(at, 3))
  const copy = g.setIndex([3, 1, 2, 0, 1]).setDrawRange(1, 2).toNonIndexed()
  const corners = [...copy.getAttribute('position')!.array]
  assert.deepEqual(corners, [0, 1, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 1, 0, 0])
  assert.deepEqual(copy.drawRange, { start: 1, count: 2 })
})
