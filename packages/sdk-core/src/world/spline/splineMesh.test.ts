// A spline mesh lays copies of its source along its curve: end to end and as they are on a straight
// line, widened, banked and turned as its points and axes say, lit as their bent surfaces face,
// each segment one mesh wearing the source's material.
import test from 'node:test'
import assert from 'node:assert/strict'
import { SplineMesh } from './splineMesh.ts'
import { listOf, near, roadTile } from './spline.fixture.ts'
import { Geometry } from '../geometry/geometry.ts'
import { BufferAttribute } from '../buffer/attribute.ts'
import { Mesh } from '../object/mesh.ts'
import { material } from '../material/index.ts'
import { geometry } from '../geometry/index.ts'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'

test('a straight curve lays copies of the source end to end, each as it is', () => {
  const tile = roadTile()
  const spline = new SplineMesh(tile, {
    points: [{ position: [0, 0, 0] }, { position: [6, 0, 0] }],
  })
  assert.equal(spline.segments.length, 1)
  const [segment] = spline.segments
  assert.ok(segment.parent === spline, 'under the spline')
  assert.ok(segment.material === tile.material, "the source's material, worn")
  assert.ok(segment.geometry.recipe === null, 'its own triangles, no box')
  const source = listOf(tile),
    n = source.length / 3
  // 6 m hold three copies of the 2 m tile, from x = 0.
  const laid = [0, 1, 2].flatMap((copy) => source.map((x, i) => (i % 3 ? x : x + 1 + 2 * copy)))
  near(listOf(segment), laid, 1e-4, 'positions')
  near(
    listOf(segment, 'normal'),
    [0, 1, 2].flatMap(() => listOf(tile, 'normal')),
    1e-6,
    'normals',
  )
  assert.deepEqual(
    listOf(segment, 'uv'),
    [0, 1, 2].flatMap(() => listOf(tile, 'uv')),
  )
  const index = Array.from(segment.geometry.index!.array)
  const own = Array.from(tile.geometry.index!.array)
  assert.deepEqual(
    index,
    [0, 1, 2].flatMap((copy) => own.map((v) => v + copy * n)),
  )
})

test("a point's width scales the source across, its length with it, and its height unless kept", () => {
  const points = [
    { position: [0, 0, 0] as const, width: 16 },
    { position: [12, 0, 0] as const, width: 16 },
  ]
  const span = (mesh: Mesh, axis: number) => {
    const list = listOf(mesh).filter((_, i) => i % 3 === axis)
    return [minOf(list), maxOf(list)]
  }
  const wide = new SplineMesh(roadTile(), { points }).segments[0]
  near(span(wide, 2), [-8, 8], 1e-4, 'across')
  near(span(wide, 1), [-0.2, 0.2], 1e-4, 'height')
  // 4 m copies: three in 12 m.
  assert.equal(
    wide.geometry.attributes.position.count,
    3 * roadTile().geometry.attributes.position.count,
  )
  const flat = new SplineMesh(roadTile(), { points, scaleHeight: false }).segments[0]
  near(span(flat, 1), [-0.1, 0.1], 1e-4, 'height kept')
  // From 8 m to 16 m by Unreal's half cosine: a quarter of the way, 14.6 % of the widening.
  const tapered = new SplineMesh(roadTile(), {
    points: [
      { position: [0, 0, 0], width: 8 },
      { position: [12, 0, 0], width: 16 },
    ],
    tile: false,
  }).segments[0]
  const across = (at: number) =>
    listOf(tapered).flatMap((x, i, all) =>
      i % 3 === 0 && Math.abs(x - at) < 1e-3 ? [all[i + 2]] : [],
    )
  const quarter = 4 * (1 + 0.5 - 0.5 * Math.cos(Math.PI / 4))
  near([minOf(across(3)), maxOf(across(3))], [-quarter, quarter], 1e-3, 'a quarter')
  near([minOf(across(6)), maxOf(across(6))], [-6, 6], 1e-3, 'halfway')
})

test('a stretched surface is lit as it faces: its normals follow the bent triangles', () => {
  // A ramp rising 1 m over 1 m along x, stretched over 4 m: it then rises 1 in 4.
  const ramp = new Geometry()
  ramp.setAttribute(
    'position',
    new BufferAttribute(Float32Array.of(0, 0, -1, 1, 1, -1, 0, 0, 1, 1, 1, 1), 3),
  )
  const slope = Math.SQRT1_2
  ramp.setAttribute(
    'normal',
    new BufferAttribute(
      new Float32Array(12).map((_, i) => [-slope, slope, 0][i % 3]),
      3,
    ),
  )
  ramp.setIndex([0, 2, 1, 2, 3, 1])
  const spline = new SplineMesh(new Mesh(ramp, material.meshStandard()), {
    points: [{ position: [0, 0, 0] }, { position: [4, 0, 0] }],
    tile: false,
  })
  const face = [-1, 4, 0].map((x) => x / Math.hypot(1, 4))
  near(
    listOf(spline.segments[0], 'normal'),
    [0, 1, 2, 3].flatMap(() => face),
    1e-5,
    'normals',
  )
  // A bank rising 1 m across 2 m, widened to 4 m with its height kept: it then rises 1 in 4.
  const bank = new Geometry()
  bank.setAttribute(
    'position',
    new BufferAttribute(Float32Array.of(0, -1, -1, 1, -1, -1, 0, 1, 1, 1, 1, 1), 3),
  )
  bank.setAttribute(
    'normal',
    new BufferAttribute(
      new Float32Array(12).map((_, i) => [0, slope, -slope][i % 3]),
      3,
    ),
  )
  bank.setIndex([0, 1, 2, 2, 1, 3])
  const wide = new SplineMesh(new Mesh(bank, material.meshStandard()), {
    points: [
      { position: [0, 0, 0], width: 4 },
      { position: [1, 0, 0], width: 4 },
    ],
    ...{ tile: false, scaleHeight: false },
  })
  const across = [0, 2, -1].map((x) => x / Math.hypot(2, 1))
  near(
    listOf(wide.segments[0], 'normal'),
    [0, 1, 2, 3].flatMap(() => across),
    1e-5,
    'widened',
  )
})

test('segments meet with no gap, and every bent normal stays unit', () => {
  const spline = new SplineMesh(roadTile(), {
    points: [
      { position: [0, 0, 0] },
      { position: [10, 2, 6] },
      { position: [20, 0, 0], roll: 0.3, width: 12 },
    ],
  })
  const tile = listOf(roadTile()),
    n = tile.length / 3
  const [first, second] = spline.segments.map((mesh) => listOf(mesh))
  const copies = first.length / 3 / n
  // The last copy's far face (x = 1) is the next segment's first copy's near face (x = −1).
  for (let v = 0; v < n; v++) {
    if (tile[v * 3] !== 1) continue
    const twin = Array.from({ length: n }, (_, w) => w).find(
      (w) =>
        tile[w * 3] === -1 &&
        tile[w * 3 + 1] === tile[v * 3 + 1] &&
        tile[w * 3 + 2] === tile[v * 3 + 2],
    )!
    const end = ((copies - 1) * n + v) * 3
    near(first.slice(end, end + 3), second.slice(twin * 3, twin * 3 + 3), 1e-4, `vertex ${v}`)
  }
  for (const mesh of spline.segments) {
    const normals = listOf(mesh, 'normal')
    for (let i = 0; i < normals.length; i += 3)
      assert.ok(Math.abs(Math.hypot(normals[i], normals[i + 1], normals[i + 2]) - 1) < 1e-5)
  }
})

test('a roll banks the source right-handed about the way the curve runs', () => {
  const tile = roadTile()
  const quarter = { roll: Math.PI / 2 }
  const banked = new SplineMesh(tile, {
    points: [
      { position: [0, 0, 0], ...quarter },
      { position: [2, 0, 0], ...quarter },
    ],
  }).segments[0]
  // About +x, a quarter turn takes y to z and z to −y.
  const turned = listOf(tile).map(
    (_, i, p) => [p[i - (i % 3)] + 1, -p[i - (i % 3) + 2], p[i - (i % 3) + 1]][i % 3],
  )
  near(listOf(banked), turned, 1e-4)
})

test('the forward and up axes say how the source lies along the curve', () => {
  // A tile modelled along z laid along a curve along x: z to x, x to −z, y kept.
  const along = new Mesh(geometry.box(8, 0.2, 2, 1, 1, 4), material.meshStandard())
  const options = {
    points: [{ position: [0, 0, 0] }, { position: [2, 0, 0] }],
    forwardAxis: 'z',
  } as const
  const laid = new SplineMesh(along, options).segments[0]
  const expected = listOf(along).map(
    (_, i, p) => [p[i - (i % 3) + 2] + 1, p[i - (i % 3) + 1], -p[i - (i % 3)]][i % 3],
  )
  near(listOf(laid), expected, 1e-4)
  // A source off the middle across is centred on the curve, as Unreal's Center Horizontally.
  along.geometry.translate(3, 0, 0)
  near(listOf(new SplineMesh(along, options).segments[0]), expected, 1e-4, 'centred')
  assert.throws(() => new SplineMesh(along, { forwardAxis: 'y', upAxis: 'y' }), RangeError)
})

test('a source of several materials keeps one run each, across every copy', () => {
  const tile = roadTile()
  tile.geometry.addGroup(0, 54, 0)
  tile.geometry.addGroup(54, 54, 1)
  const [segment] = new SplineMesh(tile, {
    points: [{ position: [0, 0, 0] }, { position: [4, 0, 0] }],
  }).segments
  assert.deepEqual(segment.geometry.groups, [
    { start: 0, count: 108, materialIndex: 0 },
    { start: 108, count: 108, materialIndex: 1 },
  ])
  const own = Array.from(tile.geometry.index!.array),
    index = Array.from(segment.geometry.index!.array)
  assert.deepEqual(
    index.slice(54, 108),
    own.slice(0, 54).map((v) => v + 48),
    "the second copy's first run",
  )
})
