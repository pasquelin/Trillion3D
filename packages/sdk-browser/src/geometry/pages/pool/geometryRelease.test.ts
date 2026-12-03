// A block of the float pool given back (`VertexPool.release`): out of the blocks, its room is the
// next geometry's that fits in it, and room given back at the end is the room left again — a pool
// whose sources come and go stays the size of what it holds.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../../scene/host/graph/graph.fixture.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { prepareWebgpuGeometry } from './geometryPrepare.ts'
import type { PageRec } from '../../selection/types.ts'
import type { GeometryBlock } from '../../rows/page/pageRowMaterial.ts'

test('a block given back leaves its room to the next geometry placed, its end to the room left', () => {
  const { device } = fakeDevice()
  const first = G.triangleAttributes(),
    second = G.triangleAttributes()
  const blocks = new Map<ReturnType<typeof G.triangleAttributes>, GeometryBlock>()
  const { vertexPool } = prepareWebgpuGeometry(
    device,
    [{ attributes: first }, { attributes: second }] as PageRec[],
    blocks,
  )
  assert.deepEqual([blocks.get(first)?.vertexBase, blocks.get(second)?.vertexBase], [0, 3])
  vertexPool.release(first)
  assert.ok(!blocks.has(first), 'out of the blocks')
  const third = G.triangleAttributes()
  assert.equal(vertexPool.place(third)?.vertexBase, 0, 'placed in the room given back')
  vertexPool.release(second)
  const fourth = G.triangleAttributes()
  assert.equal(vertexPool.place(fourth)?.vertexBase, 3, 'the end given back to the room left')
  assert.equal(vertexPool.size, 6, 'no growth for either')
})
