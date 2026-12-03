// An edit of a spline mesh bakes again the segments it changes and no other: their lists written
// in place while they hold as many copies; every other segment's mesh, lists and body untouched,
// a still spline costing nothing. Each segment is a static body of its own triangles, and a ground
// under the curve lifts it, a change of the ground baking only the segments over it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { SplineMesh } from './splineMesh.ts'
import { listOf, near, road, roadTile } from './spline.fixture.ts'
import { resolveShape } from '../../physics/kit.fixture.ts'
import type { Mesh } from '../object/mesh.ts'

/** What each segment of `spline` holds now: its mesh, geometry version, position list and body. */
const held = (spline: SplineMesh) =>
  spline.segments.map((mesh) => ({
    mesh,
    version: mesh.geometry.version,
    positions: mesh.geometry.attributes.position.array,
    physics: mesh.physics,
  }))

/** The ranks of the segments of `after` that are not what `before` held at the same rank. */
const baked = (before: ReturnType<typeof held>, after: ReturnType<typeof held>) =>
  after.flatMap((now, k) => {
    const was = before[k]
    const same =
      was && now.mesh === was.mesh && now.version === was.version && now.positions === was.positions
    return same ? [] : [k]
  })

test('moving a point of a 100-segment road bakes the four segments its tangents reach, no other', () => {
  const spline = new SplineMesh(roadTile(), { points: road(101, 10, 3) })
  assert.equal(spline.segments.length, 100)
  const before = held(spline)
  spline.setPoint(50, { position: [500, 1, 2] })
  const after = held(spline)
  // Point 50's own segments, and those on either side whose automatic tangents it moved.
  assert.deepEqual(baked(before, after), [48, 49, 50, 51])
  for (const k of [48, 49, 50, 51]) {
    // Identities, never inspected whole: a failure names the segment alone.
    assert.ok(after[k].mesh === before[k].mesh, `segment ${k}: the same mesh, rewritten`)
    assert.ok(after[k].positions === before[k].positions, `segment ${k}: as many copies, in place`)
    assert.ok(
      after[k].physics === before[k].physics,
      `segment ${k}: its body made again by the world`,
    )
  }
  // Writing the same points again bakes nothing.
  spline.points = [...spline.points]
  assert.deepEqual(baked(after, held(spline)), [])
})

test('with tangents given, a point moved bakes only its own two segments', () => {
  const points = road(11, 10).map((p) => ({ ...p, tangent: [10, 0, 0] as const }))
  const spline = new SplineMesh(roadTile(), { points })
  const before = held(spline)
  spline.setPoint(5, { position: [50, 2, 1], tangent: [10, 0, 0] })
  assert.deepEqual(baked(before, held(spline)), [4, 5])
  // A width or a roll alone is an edit of the same two.
  const again = held(spline)
  spline.setPoint(5, { position: [50, 2, 1], tangent: [10, 0, 0], width: 10, roll: 0.2 })
  assert.deepEqual(baked(again, held(spline)), [4, 5])
})

test('a segment that holds more copies takes new lists; one that holds as many, its own', () => {
  const spline = new SplineMesh(roadTile(), { points: road(3, 10) })
  const before = held(spline)
  // 10 m to 20 m: five copies to ten.
  spline.setPoint(2, { position: [30, 0, 0] })
  const after = held(spline)
  assert.ok(after[1].positions !== before[1].positions, 'new lists')
  assert.ok(after[1].mesh === before[1].mesh, 'the same mesh')
  assert.equal(
    after[1].mesh.geometry.attributes.position.count,
    10 * roadTile().geometry.attributes.position.count,
  )
})

test('a point inserted or taken out bakes the segments around it; the others keep their mesh', () => {
  const spline = new SplineMesh(roadTile(), {
    points: road(9, 10).map((p) => ({ ...p, tangent: [10, 0, 0] as const })),
  })
  const before = held(spline)
  const points = [...spline.points]
  points.splice(4, 0, { position: [35, 4, 0], tangent: [10, 0, 0] })
  spline.points = points
  const after = held(spline)
  assert.equal(after.length, 9)
  // Segments 0 to 2 where they were; 5 to 8 those that stood at 4 to 7, untouched.
  assert.deepEqual(baked(before, after.slice(0, 3)), [])
  assert.deepEqual(baked(before.slice(4), after.slice(5)), [])
  // Each named by its rank; a new one joins the children last, none of them moved.
  assert.deepEqual(
    spline.segments.map((mesh) => mesh.name),
    after.map((_, k) => `segment ${k}`),
  )
  const sameSet = (a: readonly object[], b: readonly object[]) =>
    assert.deepEqual(new Set(a), new Set(b))
  sameSet(spline.children, spline.segments)
  // Taken out again: the meshes of the segments gone left the spline's children.
  spline.points = points.filter((_, k) => k !== 4 && k !== 5)
  assert.equal(spline.segments.length, 7)
  sameSet(spline.children, spline.segments)
  spline.points = []
  assert.equal(spline.children.length, 0)
})

test('each segment is a static body of its own baked triangles, until collision is off', () => {
  const spline = new SplineMesh(roadTile(), { points: road(4, 10, 2) })
  for (const mesh of spline.segments) {
    assert.equal(mesh.physics?.type, 'static')
    const shape = resolveShape(mesh.geometry, { x: 1, y: 1, z: 1 }, 'static', undefined, mesh.name)
    near(shape.vertices!, listOf(mesh), 0, 'the triangles drawn')
    assert.equal(shape.triangles, mesh.geometry.index!.count / 3)
  }
  spline.collision = false
  assert.ok(spline.segments.every((mesh) => mesh.physics === null))
  spline.setPoint(1, { position: [10, 1, 0] })
  assert.ok(
    spline.segments.every((mesh) => mesh.physics === null),
    'an edit makes none',
  )
  spline.collision = true
  assert.ok(spline.segments.every((mesh) => mesh.physics?.type === 'static'))
  // A segment of no length draws nothing and is no body.
  spline.points = [{ position: [0, 0, 0] }, { position: [0, 0, 0] }]
  assert.equal(spline.segments[0].geometry.attributes.position.count, 0)
  assert.equal(spline.segments[0].physics, null)
})

test('on a ground the curve stands at its height plus the points’, and a change bakes the segments over it', () => {
  let lift = 0
  const ground = { heightAt: (x: number) => 0.1 * x + (x > 25 ? lift : 0) }
  const spline = new SplineMesh(roadTile(), { points: road(4, 10), ground, tile: false })
  const floor = (mesh: Mesh) => {
    const p = listOf(mesh)
    return p.flatMap((y, i) => (i % 3 === 1 ? [y - ground.heightAt(p[i - 1])] : []))
  }
  // The tile's own heights, ±0.1 m about the curve, give or take its tilt up the slope.
  for (const mesh of spline.segments)
    for (const y of floor(mesh)) assert.ok(Math.abs(Math.abs(y) - 0.1) < 0.002, `${y}`)
  // The slope tilts the frame: a normal of the top faces up the 1 in 10.
  const normals = listOf(spline.segments[0], 'normal')
  const up = normals.findIndex((y, i) => i % 3 === 1 && y > 0.9)
  near(normals.slice(up - 1, up + 2), [-0.1 / Math.hypot(1, 0.1), 1 / Math.hypot(1, 0.1), 0], 1e-4)
  const before = held(spline)
  lift = 5
  spline.groundChanged(26, -50, 40, 50)
  assert.deepEqual(baked(before, held(spline)), [2])
  assert.throws(() => spline.groundChanged(1, 0, 0, 0), RangeError)
  // Where the ground gives no finite height, the points' alone: the flat road of the tile's own.
  spline.ground = { heightAt: () => Number.NaN }
  const heights = listOf(spline.segments[0]).filter((_, i) => i % 3 === 1)
  assert.ok(
    heights.every((y) => Math.abs(Math.abs(y) - 0.1) < 1e-6),
    `${heights}`,
  )
})
