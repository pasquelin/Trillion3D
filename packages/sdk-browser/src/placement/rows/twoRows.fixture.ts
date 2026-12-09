import { Matrix4 } from '../../../../sdk-core/src/world/math/matrix4.ts'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { runtime, selectionRoot } from '../../gpu/core/transformShear.fixture.ts'
import { createPlacementRows, placementWorld, type PlacementRows } from './rows.ts'

/** Row `index` of `rows` set live, the placement of a root of the cut whose world it sends. */
export function rowRoot(rows: PlacementRows, index: number) {
  rows.live[index] = 1
  const root = selectionRoot(new Object3D(), [-1, -1, -1, 1, 1, 1], {
    of: () => placementWorld(rows, index),
  } as never)
  return Object.assign(root, { placement: { rows, index } })
}

/** Two live instance rows 10 apart along x, each the placement of a root of the cut, over a runtime
 *  that sends their worlds (`runtime`): what `updateWebgpuPlacements` follows. `moveRow(x)` writes
 *  row 1 at `x`. */
export function twoRows() {
  const rows = createPlacementRows(2)
  const roots = [0, 1].map((index) => {
    rows.matrices.set(new Matrix4().makeTranslation(index * 10, 0, 0).elements, index * 16)
    return rowRoot(rows, index)
  })
  const { rt } = runtime(new Object3D(), roots)
  Object.assign(rt.blendState, { blendGpu: [] })
  rt.lights.mobility.ensure(2, (rank) => roots[rank].world.elements)
  const moveRow = (x: number) =>
    rows.matrices.set(new Matrix4().makeTranslation(x, 0, 0).elements, 16)
  return { rows, rt, moveRow }
}
