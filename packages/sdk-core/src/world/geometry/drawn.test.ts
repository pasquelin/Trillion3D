import test from 'node:test'
import assert from 'node:assert/strict'
import { geometry } from './index.ts'
import { drawnTriangles, readList } from './drawn.ts'
import { BufferAttribute, pendingAttribute } from '../buffer/attribute.ts'
import { Geometry } from './geometry.ts'
import { namingNoVertex, pastTheLast } from './corners.fixture.ts'
import type { Primitive } from '../object/mesh.ts'
import { cornerSpan, drawnGroups, drawnLength, leftOutGroups, missingVertices } from './corners.ts'

/** The corners of a drawn quad, four per segment: `a` twice, then `b` twice. */
function corners(drawn: NonNullable<ReturnType<typeof drawnTriangles>>, quad: number) {
  const at = (v: number, from: Float32Array) => Array.from(from.subarray(v * 3, v * 3 + 3))
  return [0, 1, 2, 3].map((k) => ({
    p: at(quad * 4 + k, drawn.positions),
    n: at(quad * 4 + k, drawn.normals),
  }))
}

const attr = (values: number[], width: number) =>
  new BufferAttribute(new Float32Array(values), width)

const position = (values: number[]) => new BufferAttribute(new Float32Array(values), 3)

// A segment is two triangles whose corners all sit on its endpoints, the direction in the
// normal signed by side — the rasters widen it on screen. It was a closed prism of twelve
// triangles, as thick as a share of the geometry's diagonal.
test('a line segment draws as a quad on its endpoints, its direction signed by side', () => {
  const box = geometry.box(1, 1, 1)
  const drawn = drawnTriangles(geometry.edges(box), 'lineSegments')!
  assert.equal(drawn.lines, true)
  assert.equal(drawn.indices.length, 12 * 6, 'two triangles for each of the 12 edges')
  assert.equal(drawn.positions.length, 12 * 4 * 3, 'four corners per edge')
  assert.equal(drawn.uvs, null)
  for (let quad = 0; quad < 12; quad++) {
    const [a0, a1, b0, b1] = corners(drawn, quad)
    assert.deepEqual(a0.p, a1.p, 'both first corners on the first endpoint')
    assert.deepEqual(b0.p, b1.p, 'both last corners on the last endpoint')
    const d = b0.p.map((x, i) => x - a0.p[i])
    const length = Math.hypot(...d)
    assert.equal(length, 1, 'a unit box edge')
    for (const [corner, side] of [
      [a0, 1],
      [a1, -1],
      [b0, 1],
      [b1, -1],
    ] as const)
      corner.n.forEach((x, i) => assert.equal(x, (side * d[i]) / length))
  }
  // Every triangle has two corners on one endpoint and one on the other, sides mixed.
  for (let t = 0; t < drawn.indices.length; t += 3) {
    const quad = Math.floor(drawn.indices[t] / 4)
    const local = [0, 1, 2].map((k) => drawn.indices[t + k] - quad * 4)
    assert.ok(local.some((v) => v < 2) && local.some((v) => v >= 2))
  }
})

test('a strip, a loop and a wireframe read their segments into quads; a zero segment draws none', () => {
  const path = geometry.createBuffer({
    position: new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 2, 0]), 3),
  })
  const strip = drawnTriangles(path, 'lineStrip')!
  assert.equal(strip.indices.length / 6, 2, 'the zero-length middle segment is skipped')
  assert.equal(drawnTriangles(path, 'lineLoop')!.indices.length / 6, 3)
  const wire = drawnTriangles(geometry.box(1, 1, 1), 'triangles', { wireframe: true })!
  assert.equal(wire.lines, true)
  assert.equal(wire.indices.length / 6, 18, 'twelve box edges and six face diagonals')
  const faces = drawnTriangles(geometry.box(1, 1, 1), 'triangles')!
  assert.equal(faces.lines, undefined, 'faces stay faces')
})

// A dashed line's quads carry each corner's distance along the line, the running length of
// the segments before it — the line-distance rule —, a loop's closing segment
// running back from the total to the first vertex's 0. Any other line keeps no coordinate, and the same quads to the byte.
test('a dashed line carries the distance along the line; a solid one is unchanged', () => {
  const path = geometry.createBuffer({
    position: new BufferAttribute(new Float32Array([0, 0, 0, 3, 0, 0, 3, 4, 0]), 3),
  })
  const u = (drawn: NonNullable<ReturnType<typeof drawnTriangles>>) =>
    Array.from(drawn.uvs!).filter((_, i) => i % 2 === 0)
  const strip = drawnTriangles(path, 'lineStrip', { dashed: true })!
  assert.deepEqual(u(strip), [0, 0, 3, 3, 3, 3, 7, 7])
  assert.ok(Array.from(strip.uvs!).every((v, i) => i % 2 === 0 || v === 0))
  assert.deepEqual(u(drawnTriangles(path, 'lineLoop', { dashed: true })!).slice(8), [7, 7, 0, 0])
  // Segments count on from the one before, as a segment list's rule says.
  const pairs = drawnTriangles(path, 'lineSegments', { dashed: true })!
  assert.deepEqual(u(pairs), [0, 0, 3, 3])
  for (const reading of ['lineStrip', 'lineLoop', 'lineSegments'] as const) {
    const solid = drawnTriangles(path, reading)!,
      dashed = drawnTriangles(path, reading, { dashed: true })!
    assert.equal(solid.uvs, null, `${reading}: a solid line pays nothing`)
    assert.deepEqual(solid.positions, dashed.positions)
    assert.deepEqual(solid.normals, dashed.normals)
    assert.deepEqual(solid.indices, dashed.indices)
  }
  const faces = drawnTriangles(geometry.box(1, 1, 1), 'triangles', { dashed: true })!
  assert.deepEqual(faces, drawnTriangles(geometry.box(1, 1, 1), 'triangles'), 'faces stay faces')
})

test('drawn triangles preserve attributes, pad alpha and omit incomplete triangles', () => {
  const g = new Geometry().setAttribute('position', attr([1, 2, 3, 4, 2, 3, 1, 6, 3, 7, 8, 9], 3))
  g.setAttribute('normal', attr([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3))
  g.setAttribute('uv', attr([0, 0, 1, 0, 0, 1, 1, 1], 2))
  g.setAttribute('color', attr([1, 0, 0, 0, 1, 0, 0, 0, 1, 0.5, 0.5, 0.5], 3))
  const drawn = drawnTriangles(g, 'triangles')!
  assert.deepEqual([...drawn.indices], [0, 1, 2])
  assert.deepEqual([...drawn.positions], [1, 2, 3, 4, 2, 3, 1, 6, 3, 7, 8, 9])
  assert.deepEqual([...drawn.normals], [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1])
  assert.deepEqual([...drawn.uvs!], [0, 0, 1, 0, 0, 1, 1, 1])
  assert.deepEqual([...drawn.colors!], [1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 1, 0.5, 0.5, 0.5, 1])
  const out = new Float32Array(16).fill(99)
  assert.equal(readList(g, 'color', 4, 4, out), out)
  assert.deepEqual(out, drawn.colors)
  assert.equal(readList(g, 'missing', 3, 4), null)
  assert.equal(readList(g, 'normal', 3, 5), null)
  g.setIndex([2, 0])
  assert.equal(drawnTriangles(g, 'triangles'), null)
  assert.equal(drawnTriangles(new Geometry(), 'points'), null)
  assert.equal(
    drawnTriangles(new Geometry().setAttribute('position', attr([], 3)), 'triangles'),
    null,
  )
})

// An index a host builds may name a vertex the positions do not hold: past the last, before the
// first in signed integers, between two in floats. What exists is drawn: the triangle naming one is
// left out of the triangles and of the wireframe, as the point and the line segment are.
test('a triangle, a point or a segment naming a vertex no position holds is left out', () => {
  for (const [name, g] of Object.entries(namingNoVertex())) {
    const smooth = drawnTriangles(g, 'triangles')!
    assert.deepEqual([...smooth.indices], [0, 1, 2], `${name}, triangles: the first alone`)
    const wire = drawnTriangles(g, 'triangles', { wireframe: true })!
    assert.equal(wire.indices.length / 6, 3, `${name}, wireframe: the first triangle’s edges`)
    const dots = drawnTriangles(g, 'points')!
    assert.equal(dots.indices.length / 24, 5, `${name}, points: the five corners that exist`)
    const pairs = drawnTriangles(g, 'lineSegments')!
    assert.equal(pairs.indices.length / 6, 1, `${name}: segment 0-1 alone`)
  }
})

// A loop with a segment left out is a strip: its dashes end where its last segment drawn does,
// never back at its first vertex.
test('a loop with a segment naming a vertex past the positions draws open', () => {
  const loop = drawnTriangles(pastTheLast(), 'lineLoop', { dashed: true })!
  assert.deepEqual(
    Array.from(loop.uvs!).filter((_, i) => i % 2 === 0),
    [0, 0, 3, 3, 3, 3, 7, 7, 7, 7, 11, 11],
    '0-1, 1-2 and 2-1 drawn, 1-4 and 4-0 left out',
  )
})

// What is read of an index follows it: once it is rewritten in place and declared so, or read with
// fewer positions, a triangle naming a vertex past them is left out.
test('the corners read follow an index rewritten in place and positions replaced', () => {
  const rewrites = {
    'an index rewritten in place': (g: Geometry) => {
      g.index!.array[5] = 4
      g.index!.needsUpdate = true
    },
    'three positions': (g: Geometry) =>
      g.setAttribute('position', attr([1, 1, 1, 4, 1, 1, 4, 5, 1], 3)),
  }
  for (const [name, rewrite] of Object.entries(rewrites)) {
    const g = pastTheLast().setIndex([0, 1, 2, 2, 1, 3])
    drawnTriangles(g, 'triangles')
    rewrite(g)
    assert.deepEqual([...drawnTriangles(g, 'triangles')!.indices], [0, 1, 2], name)
  }
})

// The gate's own answers: the corners a range covers, as the drawing reads them, and how many a
// reading draws, read from the range alone where every corner names a vertex.
test('the corners a range covers, and how many a reading draws of them', () => {
  const g = pastTheLast()
  assert.deepEqual(cornerSpan(g, { start: 1.5, count: 2.7 }), { from: 1, to: 3 })
  const whole = pastTheLast().setIndex([0, 1, 2, 2, 1, 3, 0])
  assert.equal(drawnTriangles(whole.setDrawRange(Number.NaN, 3), 'triangles'), null, 'NaN start')
  const readings = ['points', 'lineSegments', 'lineStrip', 'lineLoop', 'triangles', 'sprite']
  for (const geometry of [whole, pastTheLast().setIndex(null), g])
    for (const start of [0, 1, 2])
      for (const read of readings as Primitive[]) {
        const range = geometry.setDrawRange(start, Infinity).drawRange
        const length = drawnLength(geometry, read, range)
        assert.equal(length, drawnGroups(geometry, read).length, `${read} from ${start}`)
      }
  assert.equal(leftOutGroups(g, 'sprite'), leftOutGroups(g, 'triangles'), 'a sprite, its triangles')
})

// A geometry whose index names a vertex no position holds keeps one verdict while it does, written
// again, replaced, or read with other positions — the world tells it once —, and another after
// every corner named a vertex, or after it held no index: told again.
test('one verdict on an index naming a missing vertex while it does, another after', () => {
  const g = pastTheLast(),
    verdict = missingVertices(g)
  const three = pastTheLast().setIndex([0, 4, 2, 5, 1, 4]).setDrawRange(0, 3)
  assert.equal(missingVertices(three)?.missing, 3, 'corners naming none, whatever the range')
  g.index!.needsUpdate = true
  assert.equal(missingVertices(g), verdict, 'the index written again')
  g.setIndex([0, 1, 2, 3, 1, 5])
  assert.equal(missingVertices(g), verdict, 'another index')
  g.setAttribute('position', position([1, 1, 1, 4, 1, 1, 4, 5, 1]))
  assert.equal(missingVertices(g), verdict, 'fewer positions')
  assert.equal(missingVertices(g.setIndex([0, 1, 2])), undefined, 'every corner names a vertex')
  const again = missingVertices(g.setIndex([0, 1, 4]))
  assert.ok(again && again !== verdict, 'another spell')
  const after = missingVertices(g.setIndex(null).setIndex([0, 1, 4]))
  assert.ok(after && after !== again, 'another spell after no index')
})

test('point solids preserve source deformation per original point and material size', () => {
  const g = new Geometry().setAttribute('position', attr([1, 2, 3, 8, 9, 10], 3))
  g.morphAttributes.position = [attr([2, 3, 4, 9, 10, 11], 3)]
  const drawn = drawnTriangles(g, 'points', { size: 4 })!
  assert.equal(drawn.indices.length, 48)
  assert.equal(drawn.positions.length, 144)
  assert.deepEqual([...drawn.sourceVertices!], [...Array(24).fill(0), ...Array(24).fill(1)])
  const points = new Set<string>()
  for (let i = 0; i < drawn.positions.length; i += 3)
    points.add(Array.from(drawn.positions.slice(i, i + 3)).join(','))
  assert.deepEqual(
    points,
    new Set([
      '3,2,3',
      '-1,2,3',
      '1,4,3',
      '1,0,3',
      '1,2,5',
      '1,2,1',
      '10,9,10',
      '6,9,10',
      '8,11,10',
      '8,7,10',
      '8,9,12',
      '8,9,8',
    ]),
  )
  assert.ok([...drawn.deformation!.targets[0].positions].every((x) => x === 1))
})

test('empty pending positions draw nothing without demanding unavailable vertex storage', () => {
  const g = new Geometry().setAttribute(
    'position',
    pendingAttribute(
      {
        length: 0,
        type: 'Float32Array',
        read: async () => new Float32Array(),
      },
      3,
      false,
    ),
  )
  for (const primitive of ['triangles', 'points', 'lineStrip', 'sprite'] as const)
    assert.equal(drawnTriangles(g, primitive), null)
})

test('attribute extraction leaves a caller-provided tail untouched', () => {
  const g = new Geometry().setAttribute('normal', position([1, 2, 3, 4, 5, 6]))
  const out = new Float32Array(9).fill(99)
  assert.equal(readList(g, 'normal', 3, 2, out), out)
  assert.deepEqual(Array.from(out), [1, 2, 3, 4, 5, 6, 99, 99, 99])
  out.fill(77)
  assert.equal(readList(g, 'normal', 3, 0, out), out)
  assert.deepEqual(Array.from(out), Array(9).fill(77))
})
