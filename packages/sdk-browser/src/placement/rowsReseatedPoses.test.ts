// A row seated on another mesh draws another instance: its motion is its own from there, never
// measured from the pose the row's former owner was drawn at — as a scene streams in, its meshes
// take one another's rows (#1598). The cut hears it a newcomer (`GpuSelection.followPoses`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4 } from '../../../sdk-core/src/world/math/matrix4.ts'
import { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import { runtime, selectionRoot } from '../gpu/core/transformShear.fixture.ts'
import { createPlacementRows, placementWorld } from './rows/rows.ts'
import { updateWebgpuPlacements } from './webgpuPlacements.ts'

test('a row seated on another mesh is new there: the cut hears its placement a newcomer', () => {
  const rows = createPlacementRows(2)
  const roots = [0, 1].map((index) => {
    rows.matrices.set(new Matrix4().makeTranslation(index * 10, 0, 0).elements, index * 16)
    rows.live[index] = 1
    const root = selectionRoot(new Object3D(), [-1, -1, -1, 1, 1, 1], {
      of: () => placementWorld(rows, index),
    } as never)
    return Object.assign(root, { placement: { rows, index } })
  })
  const { rt } = runtime(new Object3D(), roots)
  Object.assign(rt.blendState, { blendGpu: [] })
  rt.lights.mobility.ensure(2, (rank) => roots[rank].world.elements)
  // The pairs the cut's kept poses are told, as `[placement, the one it follows]`.
  const told: number[][] = []
  const cut = {
    followPoses(pairs: Int32Array, n: number) {
      for (let i = 0; i < n; i++) told.push([pairs[2 * i], pairs[2 * i + 1]])
    },
    parkWorld() {},
    markWorld() {},
    drawDistanceWorld() {},
    rootParentWorld: () => true,
  }
  Object.assign(rt.run, { gpuSelection: cut })
  const [car, bus, van] = [new Object3D(), new Object3D(), new Object3D()] as never[]
  rows.sources = [car, bus]
  updateWebgpuPlacements(rt, rows, 0, 1)
  assert.deepEqual(told, [], 'the first follow seats the rows: no arrival')
  // The van takes the bus's row and stands elsewhere; the car's row is written again where it is.
  rows.sources = [car, van]
  rows.matrices.set(new Matrix4().makeTranslation(30, 0, 0).elements, 16)
  updateWebgpuPlacements(rt, rows, 0, 1)
  assert.deepEqual(told, [[1, -1]], 'the van is new to its row')
  told.length = 0
  rows.matrices.set(new Matrix4().makeTranslation(31, 0, 0).elements, 16)
  updateWebgpuPlacements(rt, rows, 1, 1)
  assert.deepEqual(told, [], 'once seated, it follows its own pose')
})
