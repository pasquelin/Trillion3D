// A row seated on another mesh draws another instance, and a row shown again after it was parked
// draws one no drawn frame showed there: the motion of each is its own from there, never measured
// from the pose the row held — as a scene streams in, its meshes take one another's rows, and a
// model placed again takes the rows one destroyed gave back (#1598). The cut hears a newcomer
// (`GpuSelection.followPoses`): at once for a row re-seated, unless the session named the instance
// it follows (`weak`) for a row shown again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4 } from '../../../sdk-core/src/world/math/matrix4.ts'
import { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import { runtime, selectionRoot } from '../gpu/core/transformShear.fixture.ts'
import { createPlacementRows, placementWorld } from './rows/rows.ts'
import { updateWebgpuPlacements } from './webgpuPlacements.ts'

/** Two placed rows over a cut that records the pairs its kept poses are told, as `[placement,
 *  the one it follows, weak]`. */
function placedRows() {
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
  const told: (number | boolean)[][] = []
  const cut = {
    followPoses(pairs: Int32Array, n: number, weak = false) {
      for (let i = 0; i < n; i++) told.push([pairs[2 * i], pairs[2 * i + 1], weak])
    },
    parkWorld() {},
    markWorld() {},
    drawDistanceWorld() {},
    rootParentWorld: () => true,
  }
  Object.assign(rt.run, { gpuSelection: cut })
  /** Row 1 written at `x`. */
  const moveRow = (x: number) =>
    rows.matrices.set(new Matrix4().makeTranslation(x, 0, 0).elements, 16)
  return { rows, rt, told, moveRow }
}

test('a row seated on another mesh is new there: the cut hears its placement a newcomer', () => {
  const { rows, rt, told, moveRow } = placedRows()
  const [car, bus, van] = [new Object3D(), new Object3D(), new Object3D()] as never[]
  rows.sources = [car, bus]
  updateWebgpuPlacements(rt, rows, 0, 1)
  assert.deepEqual(told, [], 'the first follow seats the rows: no arrival')
  // The van takes the bus's row and stands elsewhere; the car's row is written again where it is.
  rows.sources = [car, van]
  moveRow(30)
  updateWebgpuPlacements(rt, rows, 0, 1)
  assert.deepEqual(told, [[1, -1, false]], 'the van is new to its row')
  told.length = 0
  moveRow(31)
  updateWebgpuPlacements(rt, rows, 1, 1)
  assert.deepEqual(told, [], 'once seated, it follows its own pose')
})

test('a row shown again after it was parked arrives anew, unless the session named whom it follows', () => {
  const { rows, rt, told, moveRow } = placedRows()
  updateWebgpuPlacements(rt, rows, 0, 1)
  // Parked — its placement gone —, then taken again elsewhere, by the same object or another.
  rows.live[1] = 0
  updateWebgpuPlacements(rt, rows, 1, 1)
  assert.deepEqual(told, [], 'parked: nothing drawn to follow')
  rows.live[1] = 1
  moveRow(40)
  updateWebgpuPlacements(rt, rows, 1, 1)
  assert.deepEqual(told, [[1, -1, true]], 'shown again: a newcomer the session may name better')
  told.length = 0
  moveRow(41)
  updateWebgpuPlacements(rt, rows, 1, 1)
  assert.deepEqual(told, [], 'drawn since: it follows its own pose')
})
