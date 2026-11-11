// Copies of a compiled model a full-scope compile partitioned (`object.instances(model, { capacity
// })`): its objects stream on the main grid, a small model's all in one cell, the core keeping none
// of its meshes. That cell is the model's content: each copy places its every node on a row of its
// mesh, beside the rows the cells place — the object's world times the copy's matrix times the
// node's pose —, drawn while among the count, within the object's distance, under no node the
// copies hide, a hit naming the copy; destroyed, given back. The cell is read at the first copies
// (`modelCellRead.test.ts`): here, before they are placed. Oracle: the repository's compiled test
// scenes, read as a world reads them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { Matrix4 } from '../../../../../sdk-core/src/world/math/matrix4.ts'
import { Ray } from '../../../../../sdk-core/src/world/math/volumes.ts'
import { Vector3 } from '../../../../../sdk-core/src/world/math/vector3.ts'
import { transformPointRow } from '../../../../../math/src/vector/vector.ts'
import { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import {
  INSTANCE_DATA_STRIDE,
  rowCopyCentre,
  rowDrawDistance,
  type PlacementRows,
} from '../../../placement/rows/rows.ts'
import { rowCell, rowPlacement } from '../../../geometry/partition/rowCells.ts'
import { SHADOWLESS_ROOT } from '../../../visibility/shader/castingMark.ts'
import type { Engine } from '../../engine/types.ts'
import { createWorldRaycast } from '../raycast.ts'
import { createWorldModels } from './models.ts'
import { createWorldRanks } from '../ranks.ts'
import { createWorldPoses } from '../poses/poses.ts'
import type { PoseComposer } from '../poses/poseState.ts'
import { compiledModel } from './compiledModel.fixture.ts'
import { placementIndex, type LoadedModel } from './loadedModel.ts'
import { answerModelInstances, type ModelInstances } from './modelInstances.ts'
import { copiedCell } from './modelInstanceCell.ts'
import { readCell, type ModelCell } from './modelCellRead.ts'
import { nodeRows } from './nodeRows.ts'
import { writeModelNode } from './modelNodes.ts'
import { families } from '../../host/families.ts'

// As a world's loader says it (`../loader.ts`).
answerModelInstances()

/** `capacity` copies of `model`, copy `i` 20 m along x, the object 5 m up, in a scene, its one cell
 *  read; the world's models placing them, their rows written. */
async function copiesOf(model: LoadedModel, capacity: number) {
  const copies = object.instances(model, { capacity }) as ModelInstances
  await readCell(model.record)
  for (let at = 0; at < capacity; at++)
    copies.setMatrixAt(at, new Matrix4().makeTranslation(20 * at, 0, 0))
  copies.position.set(0, 5, 0)
  const scene = new Object3D()
  scene.add(copies)
  scene.updateMatrixWorld(true)
  const models = createWorldModels(createWorldRanks())
  assert.equal(models.place(copies), undefined, 'placed, its rows taken')
  models.pose(copies, true)
  const cell = copiedCell(copies)!
  return { copies, scene, models, ...cell, first: placementIndex(copies) }
}

/** Where row `row` of `rows` stands on x and y, and whether it is drawn. */
const rowAt = (rows: PlacementRows, row: number) => [
  rows.matrices[16 * row + 12],
  rows.matrices[16 * row + 13],
  rows.live[row],
]

test('a full-scope compile puts a small model in one cell, which every copy draws', async (t) => {
  const terrain = await compiledModel(t, 'mountain-terrain')
  const { record } = terrain
  assert.equal(record.scene.partitions.length, 1, 'partitioned: its mesh streams on the main grid')
  assert.ok(record.cell && 'page' in record.cell, 'its one index page, read by its first copies')
  const { copies, nodes, rows, first } = await copiesOf(terrain, 3)
  // Read since its page was asserted: its type no longer the page's.
  const cell = record.cell as ModelCell | undefined
  assert.ok(cell && 'rows' in cell, 'its one cell, read')
  assert.equal(cell.rows.nodes, 1, 'the terrain alone')
  assert.deepEqual([cell.rows.ranks[0], cell.rows.ranks[1]], [-1, 0], 'at the root, mesh 0')
  const links = nodes[0]!.mesh.links.map((link) => link.placements!)
  assert.equal(links.length, 5, 'one row a copy in each of its five primitives')
  assert.equal(new Set(rows).size, 3, 'a row of its own a copy, culled on its own')
  for (const placed of links)
    assert.deepEqual(
      [0, 1, 2].map((copy) => rowAt(placed, rows[copy]!)),
      [
        [0, 5, 1],
        [20, 5, 1],
        [40, 5, 1],
      ],
      'the object’s world times each copy’s matrix',
    )
  assert.deepEqual(
    [0, 1, 2].map((copy) => rowPlacement({ rows: links[0]!, index: rows[copy]! })),
    [first, first + 1, first + 2],
    'each row lies at its copy’s placement, as a hit names it',
  )
  assert.equal(rowCell(links[0]!, rows[0]!)?.hlod, -1, 'in no HLOD cell: always loaded')
  assert.equal(terrain.lights.length, 1, 'the source keeps its file’s light')
  assert.equal(copies.lights.length, 0, 'no light of the file per copy')
})

test('the copies’ count, distance and shadow reach the rows of the cell', async (t) => {
  const { copies, models, nodes, rows } = await copiesOf(
    await compiledModel(t, 'mountain-terrain'),
    3,
  )
  const placed = nodes[0]!.mesh.links[2]!.placements!
  copies.count = 2
  models.pose(copies, true)
  assert.deepEqual(
    [0, 1, 2].map((copy) => placed.live[rows[copy]!]),
    [1, 1, 0],
    'the copy past the count parked',
  )
  assert.equal(rowDrawDistance({ rows: placed, index: rows[1]! }), undefined, 'at every distance')
  assert.equal(placed.casting[rows[1]!]! & SHADOWLESS_ROOT, 0, 'casting as its mesh says')
  copies.maxDrawDistance = 40
  copies.castShadow = false
  models.pose(copies, true)
  assert.deepEqual(rowDrawDistance({ rows: placed, index: rows[0]! }), {
    ...{ min: 0, max: 40, perInstance: true },
  })
  assert.ok(placed.casting[rows[1]!]! & SHADOWLESS_ROOT, 'shadowless with the object')
  models.pose(copies, false)
  assert.deepEqual(
    [...rows].map((row) => placed.live[row]),
    [0, 0, 0],
    'the object hidden',
  )
})

test('a node the copies hide hides the cell’s rows it hangs, and a hit names the copy', async (t) => {
  // The scalp's cell hangs it under the core's Root, beside its Hair.
  const hair = await compiledModel(t, 'hair-strands')
  const { copies, models, nodes, rows, first } = await copiesOf(hair, 2)
  const placed = nodes[0]!.mesh.links[0]!.placements!
  const root = copies.getObjectByName('Root')!
  const under = nodeRows(copies, root)!
  assert.ok(under.anchor({ rows: placed, index: rows[1]! }) === under.node, 'it hangs from Root')
  copies.getObjectByName('Hair')!.visible = false
  models.pose(copies, true)
  assert.deepEqual(
    [...rows].map((row) => placed.live[row]),
    [1, 1],
    'a sibling hides none',
  )
  // Root moved 3 up in the copies' own pose: every copy's scalp with it, the file's graph left.
  const before = placed.matrices[16 * rows[1]! + 13]!
  root.position.y += 3
  writeModelNode(root)
  models.pose(copies, true)
  assert.equal(placed.matrices[16 * rows[1]! + 13]! - before, 3, 'the scalp with its Root')
  assert.equal(nodes[0]!.parent.position.y, root.position.y - 3, 'the graph’s Root unmoved')
  root.visible = false
  models.pose(copies, true)
  assert.deepEqual(
    [...rows].map((row) => placed.live[row]),
    [0, 0],
    'parked in every copy',
  )
  const hit = {
    ...{ object: nodes[0]!.mesh.nodes[0]!, point: new Vector3(), normal: new Vector3(0, 1, 0) },
    ...{ distance: 3, face: 0, placement: rowPlacement({ rows: placed, index: rows[1]! }) },
  }
  const engine = { castRay: () => Promise.resolve(hit) } as unknown as Engine
  const canvas = { clientWidth: 4, clientHeight: 4, width: 4, height: 4 } as HTMLCanvasElement
  const cast = createWorldRaycast(
    () => new Camera('perspective', { fov: 50 }),
    canvas,
    () => null,
    () => engine,
    () => [hair, copies],
    async () => true,
  )
  const answer = await cast(new Ray(new Vector3(0, 9, 0), new Vector3(0, -1, 0)))
  // Compared, never inspected: a model's graph printed whole is no failure message.
  assert.ok(answer?.object === copies, 'the copies themselves')
  assert.equal(answer?.instanceId, 1, 'the second copy')
  assert.equal(hit.placement, first + 1)
})

test('copies written send the rows of the cell; destroyed, they give them back', async (t) => {
  const { copies, scene, models, nodes, rows } = await copiesOf(
    await compiledModel(t, 'mountain-terrain'),
    3,
  )
  const { mesh } = nodes[0]!,
    placed = mesh.links.map((link) => link.placements!)
  const poses = createWorldPoses()
  copies._link = {
    instances: (node: Object3D, from: number, to: number) => poses.instances(node, from, to),
    pose: (node: Object3D) => poses.moved(node),
  } as unknown as typeof copies._link
  const sent: number[][] = []
  const send = (rows: PlacementRows, pairs: ArrayLike<number>, runs: number) => {
    for (let run = 0; run < runs; run++)
      sent.push([placed.indexOf(rows), pairs[2 * run]!, pairs[2 * run + 1]!])
  }
  copies.setMatrixAt(1, new Matrix4().makeTranslation(7, 0, 0))
  poses.apply(scene, new Map(), models, send)
  const copy1 = placed.map((_, at) => [at, rows[1]!, rows[1]!])
  assert.deepEqual(sent, copy1, 'copy 1’s row in each primitive, alone')
  assert.deepEqual(rowAt(placed[0]!, rows[1]!), [7, 5, 1])
  const free = mesh.free.length
  sent.length = 0
  poses.forgetModel(models, copies)
  assert.deepEqual(
    [...rows].map((row) => placed[0]!.live[row]),
    [0, 0, 0],
    'every row parked',
  )
  assert.equal(mesh.free.length, free + 3, 'given back to the rows the cells place by')
  assert.equal(rowCell(placed[0]!, rows[0]!), undefined, 'lying nowhere')
  poses.apply(scene, new Map(), models, send)
  const told = (row: number, at: number) =>
    sent.some(([k, a, b]) => k === at && a! <= row && row <= b!)
  assert.ok(
    placed.every((_, at) => [...rows].every((row) => told(row, at))),
    'each told written before the next frame',
  )
})

test('a move of the copies once linked sends their world alone, each cell row at its copy', async (t) => {
  const linked: [number, number[][], boolean][] = []
  const composer: PoseComposer = {
    key: {},
    epoch: 0,
    link: (_, world, links, whole) =>
      void linked.push([world[13]!, links.map((l) => [l.index, l.local[12]!]), whole]),
  }
  const { copies, scene, models, nodes, rows } = await copiesOf(
    await compiledModel(t, 'mountain-terrain'),
    2,
  )
  const poses = createWorldPoses()
  copies._link = { pose: (node: Object3D) => poses.moved(node) } as unknown as typeof copies._link
  copies.position.set(0, 9, 0)
  poses.apply(scene, new Map(), models, () => {}, composer)
  const primitives = nodes[0]!.mesh.links.length
  const each = (copy: number) => Array.from({ length: primitives }, () => [rows[copy]!, 20 * copy])
  assert.deepEqual(linked, [[9, [...each(0), ...each(1)], true]], 'every row at its copy’s matrix')
  linked.length = 0
  copies.position.set(0, 12, 0)
  poses.apply(scene, new Map(), models, () => {}, composer)
  assert.deepEqual(linked, [[12, [], false]], 'a move: one world, no row')
})

test('each copy’s random number and its object’s fade group reach the rows of the cell', async (t) => {
  await families.modelCopies.load()
  const { copies, models, nodes, rows } = await copiesOf(
    await compiledModel(t, 'mountain-terrain'),
    3,
  )
  copies.setCullDistances(10, 30)
  models.pose(copies, true)
  const placed = nodes[0]!.mesh.links[2]!.placements!
  const data = (copy: number) =>
    [0, 1].map((k) => placed.instanceData?.[INSTANCE_DATA_STRIDE * rows[copy]! + k] ?? 0)
  const [a, b, c] = [0, 1, 2].map(data)
  assert.ok(a![0]! > 0 && b![0]! > 0 && a![0] !== b![0], `each copy its own number: ${a} ${b}`)
  assert.ok(a![1]! > 0 && a![1] === b![1] && b![1] === c![1], 'its object’s fade group')
  // Each row carries the whole copy's centre in its node's frame: placed by the row, the centre of
  // the model's box placed by the copy.
  const { min, max } = copies.bounds
  const model = [(min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2]
  for (const copy of [0, 1, 2]) {
    const row = rows[copy]!,
      world = placed.matrices.subarray(16 * row, 16 * row + 16),
      [x, y, z] = rowCopyCentre({ rows: placed, index: row }, [0, 0, 0])
    const at = [0, 1, 2].map((k) => transformPointRow(world, k, x, y, z))
    // The copy's world: its object 5 m up, the copy 20 m a copy along x.
    const expected = [model[0]! + 20 * copy, model[1]! + 5, model[2]!]
    at.forEach((v, k) => assert.ok(Math.abs(v - expected[k]!) < 1e-3, `copy ${copy}: ${at}`))
  }
})
