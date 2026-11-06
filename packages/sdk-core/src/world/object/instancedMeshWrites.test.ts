// What an instanced mesh tells the world it hangs in (`SceneLink.instances`): the placements a write
// reaches — one, a run, the runs `addUpdateRange` named, or all — and those its count draws or stops
// drawing; a write the mesh cannot take is refused by name, nothing told.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from './index.ts'
import { geometry } from '../geometry/index.ts'
import { Matrix4 } from '../math/matrix4.ts'
import type { SceneLink } from './sceneLink.ts'

/** An instanced mesh of `capacity` placements in a world recording what it is told. */
function linked(capacity: number) {
  const told: [number, number][] = []
  const mesh = object.instanced(geometry.box(1, 1, 1), undefined, capacity)
  const instances = (_: unknown, from: number, to: number) => void told.push([from, to])
  mesh._link = { instances } as unknown as SceneLink
  return { mesh, told }
}

test('a placement starts at the mesh’s own pose, and reads back as written', () => {
  const { mesh, told } = linked(3)
  assert.deepEqual([...mesh.instanceMatrix.array.subarray(16, 32)], [...new Matrix4().elements])
  const version = mesh.instanceMatrix.version
  mesh.setMatrixAt(1, new Matrix4().makeTranslation(1, 2, 3))
  assert.deepEqual(
    mesh.getMatrixAt(1, new Matrix4()).elements.slice(12, 15),
    Float64Array.of(1, 2, 3),
  )
  assert.deepEqual(told, [[1, 1]])
  assert.ok(mesh.instanceMatrix.version > version, 'its readers see it changed')
})

test('a run, the runs a hand write names, or all of them when it names none, are told', () => {
  const { mesh, told } = linked(10)
  mesh.setMatrices(new Float32Array(3 * 16), 4)
  mesh.instanceMatrix.addUpdateRange(16 * 2, 16)
  mesh.instanceMatrix.addUpdateRange(16 * 7 + 3, 20)
  mesh.instanceMatrix.needsUpdate = true
  mesh.instanceMatrix.needsUpdate = true
  assert.deepEqual(told, [
    [4, 6],
    [2, 2],
    [7, 8],
    [0, 9],
  ])
  assert.equal(mesh.instanceMatrix.updateRanges.length, 0, 'each run told once')
})

test('the placements a new count draws or stops drawing are told, the first ones drawn', () => {
  const { mesh, told } = linked(10)
  assert.equal(mesh.count, 10, 'every placement at first')
  mesh.count = 4
  mesh.count = 6
  mesh.count = 6
  assert.deepEqual(told, [
    [4, 9],
    [4, 5],
  ])
})

test('a write the mesh cannot take is refused by name, nothing told', () => {
  const { mesh, told } = linked(4)
  const refused = { code: 'INVALID_INSTANCES' }
  for (const count of [5, -1, 1.5]) assert.throws(() => (mesh.count = count), refused)
  assert.throws(() => mesh.setMatrices(new Float32Array(17)), refused)
  assert.throws(() => mesh.setMatrices(new Float32Array(32), 3), refused)
  assert.throws(() => mesh.setMatrixAt(4, new Matrix4()), refused)
  assert.throws(() => mesh.getMatrixAt(-1, new Matrix4()), refused)
  assert.throws(() => object.instanced(geometry.box(1, 1, 1), undefined, -2), refused)
  assert.deepEqual(told, [])
  assert.equal(mesh.count, 4)
})
