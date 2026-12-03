// Where a world's cells are merged ahead of the view (`ahead.ts`): a cell is reached where its
// placements' geometry lies, its box their geometries' boxes under their worlds — not where they
// stand. Long meshes whose pivots lie behind the camera and past the view's reach of 100 m, their
// geometry crossing the view, are reached; the same meshes as points standing there are not.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import { createAssemblyView } from './ahead.ts'
import type { Cell } from './cells.ts'
import { fakeMesh } from './assemblies.fixture.ts'

/** A cell of two placements standing at `z`, unturned, whose geometry spans `fromZ` to `toZ` along
 *  their own third axis. */
function cellAt(z: number, fromZ: number, toZ: number): Cell {
  const geometry = { boundingBox: { min: { x: 0, y: 0, z: fromZ }, max: { x: 1, y: 1, z: toZ } } }
  const placed = (x: number) => {
    const mesh = fakeMesh(x, { geometry })
    const e = mesh.matrixWorld.elements
    e[0] = e[5] = e[10] = e[15] = 1
    e[14] = z
    return mesh
  }
  return { key: `${z}`, members: new Set([placed(0), placed(1)]), changed: 0, version: 1 }
}

test('a cell whose placements stand far and out of view is reached where their geometry crosses it', () => {
  // At the origin, looking down -z; the placements stand 150 m behind.
  const camera = new Camera('perspective')
  camera.lookAt(0, 0, -1)
  const view = createAssemblyView(() => camera)
  view.set()
  assert.equal(
    view.reaches(cellAt(150, 0, 0)),
    false,
    'points standing there: neither seen nor near',
  )
  assert.equal(view.reaches(cellAt(150, -400, 0)), true, '400 m long, reaching 250 m ahead: seen')
})
