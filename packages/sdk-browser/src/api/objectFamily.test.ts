// The page's `object` family: the core's members, and the meshes laid along a curve, whose code
// arrives on first use and lays its source once its vertices are read.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object as placed } from '../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../sdk-core/src/world/material/index.ts'
import { Mesh } from '../../../sdk-core/src/world/object/mesh.ts'
import { families } from '../session/host/families.ts'
import { object } from './objectFamily.ts'

test("the page's object family keeps every member of the core's", () => {
  for (const [name, member] of Object.entries(placed))
    assert.equal(object[name as keyof typeof placed], member, name)
})

test('a spline mesh fetches its code on first use and lays its source once its vertices are read', async () => {
  assert.equal(families.splineMesh.arrived, false, 'nothing fetched before a spline')
  const tile = new Mesh(geometry.box(2, 0.2, 8, 4, 1, 1), material.meshStandard())
  const read: string[] = []
  const load = tile.geometry.loadVertices.bind(tile.geometry)
  tile.geometry.loadVertices = async () => (read.push('vertices'), load())
  const road = await object.splineMesh(tile, {
    points: [{ position: [0, 0, 0] }, { position: [6, 0, 0], width: 8 }],
  })
  assert.equal(families.splineMesh.arrived, true)
  assert.deepEqual(read, ['vertices'])
  assert.equal(road.isSplineMesh, true)
  assert.equal(road.segments.length, 1)
  assert.equal(road.segments[0].geometry.attributes.position.count, 3 * 48)
  await assert.rejects(object.splineMesh(tile, { forwardAxis: 'y', upAxis: 'y' }), RangeError)
})
