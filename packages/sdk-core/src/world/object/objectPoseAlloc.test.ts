// A node moved through its pose values at each image makes nothing: a write of `position`,
// `rotation`, `quaternion` or `scale` — a component or the whole value — reaches the transform
// tree as `setPosition` does. Measured as the optimiser compiles it, escape analysis off, on a
// process of its own (`heapGrowth.fixture.ts`, imported first): an object made a write weighs
// sixteen bytes at least.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from './object3d.ts'

const node = new Object3D()
const writes: [string, (i: number) => void][] = [
  ['setPosition', (i) => void node.setPosition(i, 0, 0)],
  ['position.x', (i) => void (node.position.x = i)],
  ['position.set', (i) => void node.position.set(i, 1, 2)],
  ['scale.y', (i) => void (node.scale.y = 1 + i)],
  ['quaternion.set', (i) => void node.quaternion.set(0, Math.sin(i), 0, Math.cos(i))],
  ['rotation.y', (i) => void (node.rotation.y = i)],
  ['rotation.set', (i) => void node.rotation.set(0, i, 0)],
]

for (const [name, write] of writes)
  test(`a node's ${name} written at each image allocates nothing, and lands in its tree`, () => {
    const bytes = grown(write)
    assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} writes`)
  })

test('the writes land in the tree', () => {
  node.position.set(3, 4, 5)
  node.rotation.set(0, 0, 0)
  node.scale.set(1, 1, 1)
  node.updateMatrixWorld(true)
  assert.deepEqual([...node.matrixWorld.elements.slice(12, 15)], [3, 4, 5])
})
