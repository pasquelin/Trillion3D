// A copy of a model of several meshes fades and is measured as one, as the reference measures an
// instance to its bounds' centre (`LocalBoundsCenter`): each mesh's row carries the centre of the
// whole model's box in that mesh's frame, so the trunk and the crown of a tree, two nodes apart,
// measure their fade to one point of the world — the record a raster reads (`placementSource`), the
// item a translucent pass reads and the scene trace's copy words all from it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4 } from '../../../../../sdk-core/src/world/math/matrix4.ts'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { SceneLink } from '../../../../../sdk-core/src/world/object/sceneLink.ts'
import { transformPointRow } from '../../../../../math/src/vector/vector.ts'
import { rowCopyCentre, type PlacementRows } from '../../../placement/rows/rows.ts'
import { placementSource } from '../../../frame/render/placementTables.ts'
import { families } from '../../host/families.ts'
import { createWorldModels } from './models.ts'
import { createWorldRanks } from '../ranks.ts'
import { loadedModel, meshLinks } from './models.fixture.ts'
import { ModelInstances } from './modelInstances.ts'

await families.modelCopies.load()

/** Two copies of a tree whose trunk stands at its origin and whose crown hangs 5 m above it, its
 *  box 10 m tall: placed 100 m apart along x, fading from 40 to 60 m. */
function trees() {
  const { loaded, drawn, source } = loadedModel(meshLinks(2))
  drawn[1]!.position.set(0, 5, 0)
  source.updateMatrixWorld(true)
  const copies = new ModelInstances(loaded, 2)
  copies.bounds.set({ x: -1, y: 0, z: -1 }, { x: 1, y: 10, z: 1 })
  for (let at = 0; at < 2; at++)
    copies.setMatrixAt(at, new Matrix4().makeTranslation(100 * at, 0, 0))
  const scene = new Object3D()
  scene.add(copies)
  scene.updateMatrixWorld(true)
  copies._link = { instances() {} } as Partial<SceneLink> as SceneLink
  copies.setCullDistances(40, 60)
  const models = createWorldModels(createWorldRanks())
  const [trunk, crown] = models.drawsOf(copies).rowed.map(({ rows }) => rows)
  models.pose(copies, true)
  return { trunk: trunk!, crown: crown! }
}

/** Where row `index` of `rows` puts the centre it carries, in the world. */
function placed(rows: PlacementRows, index: number) {
  const [x, y, z] = rowCopyCentre({ rows, index }, [0, 0, 0])
  const world = rows.matrices.subarray(index * 16, (index + 1) * 16)
  return [0, 1, 2].map((row) => transformPointRow(world, row, x, y, z))
}

test('the meshes of a copy carry the centre of the whole copy, each in its own frame: one point of the world', () => {
  const { trunk, crown } = trees()
  for (const [copy, x] of [
    [1, 0],
    [2, 100],
  ] as const) {
    assert.deepEqual(rowCopyCentre({ rows: trunk, index: copy }, [0, 0, 0]), [0, 5, 0])
    assert.deepEqual(rowCopyCentre({ rows: crown, index: copy }, [0, 0, 0]), [0, 0, 0])
    assert.deepEqual(placed(trunk, copy), [x, 5, 0], 'the trunk measures to the middle of the tree')
    assert.deepEqual(placed(crown, copy), placed(trunk, copy), 'so does the crown')
  }
})

test('the record a raster reads of each mesh takes the centre of the whole copy, not its mesh’s box', () => {
  const { trunk, crown } = trees()
  // Each root bounded by its own mesh's box: the trunk's 0 to 4 m up, the crown's 2 m about its node.
  const roots = [
    { placement: { rows: trunk, index: 1 }, localBox: Float64Array.of(-1, 0, -1, 1, 4, 1) },
    { placement: { rows: crown, index: 1 }, localBox: Float64Array.of(-2, -2, -2, 2, 2, 2) },
  ]
  const source = placementSource({
    layout: { selectionRoots: roots, placement: { baseOfRoot: [] } },
    vis: { rootOffsets: { rowOf: () => undefined } },
    run: {},
  } as never)
  const centre = new Float64Array(3)
  source.centre(0, centre)
  assert.deepEqual([...centre], [0, 5, 0])
  source.centre(1, centre)
  assert.deepEqual([...centre], [0, 0, 0])
})
