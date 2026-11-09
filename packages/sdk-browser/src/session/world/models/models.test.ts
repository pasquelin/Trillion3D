import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { createPlacementRows } from '../../../placement/rows/rows.ts'
import { createWorldModels } from './models.ts'
import { createWorldRanks } from '../ranks.ts'
import { createWorldPoses } from '../poses/poses.ts'
import { loadedModel } from './models.fixture.ts'
import { placeModel } from './loadedModel.ts'
import { writeModelNode } from './modelNodes.ts'
import { eachRun } from '../poses/rowRuns.fixture.ts'

test('each drawn mesh of a model is a source at one row, its ranks moved past the models before', () => {
  const models = createWorldModels(createWorldRanks())
  const first = loadedModel([{ meshes: 0 }, { meshes: 1 }]),
    second = loadedModel([{ meshes: 0 }])
  const a = models.drawsOf(first.loaded),
    b = models.drawsOf(second.loaded)
  assert.deepEqual(
    a.draws.map((draw) => [draw.mesh, draw.rows?.capacity]),
    [
      [0, 1],
      [1, 1],
    ],
  )
  assert.equal(b.draws[0].mesh, 2, 'its block starts past the first model’s')
  assert.equal(models.drawsOf(first.loaded), a, 'made once')
  assert.equal(a.draws[0].declaration, first.drawn[0].material)
  assert.equal(a.draws[0].node, undefined, 'no node stands for it')
  assert.equal(a.draws[0].rows?.sources?.[0], first.drawn[0], 'the mesh stays its animation source')
})

test('posing a model writes the row of each mesh from its graph, shown or not', () => {
  const models = createWorldModels(createWorldRanks())
  const { loaded, drawn } = loadedModel([{ meshes: 0 }, { meshes: 1 }])
  drawn[0].position.set(0, 2, 0)
  loaded.position.set(3, 0, 0)
  loaded.updateMatrixWorld(true)
  const { rowed } = models.drawsOf(loaded)
  models.pose(loaded, true)
  const row = (at: number) => Array.from(rowed[at].rows.matrices.slice(12, 15))
  assert.deepEqual(
    [row(0), row(1)],
    [
      [3, 2, 0],
      [3, 0, 0],
    ],
  )
  assert.deepEqual([rowed[0].rows.live[0], rowed[1].rows.live[0]], [1, 1])
  // Hidden through the placement's own node: the graph keeps its file's visibility.
  drawn[1].name = 'second'
  loaded.getObjectByName('second')!.visible = false
  loaded.position.set(5, 0, 0)
  loaded.updateMatrixWorld(true)
  models.pose(loaded, true)
  assert.deepEqual(
    [row(0), rowed[1].rows.live[0]],
    [[5, 2, 0], 0],
    'moved, and a hidden mesh parked',
  )
  models.pose(loaded, false)
  assert.deepEqual([rowed[0].rows.live[0], rowed[1].rows.live[0]], [0, 0], 'the model hidden')
})

test('a model never built is never posed, and a mesh the cells place keeps their rows', () => {
  const models = createWorldModels(createWorldRanks())
  const placements = createPlacementRows(4)
  const { loaded, drawn } = loadedModel([{ meshes: 0, placements }])
  assert.equal(models.pose(loaded, true), undefined)
  const [draw] = models.drawsOf(loaded).draws
  assert.equal(draw.rows, placements, 'the cells’ rows, read where the loader keeps them')
  assert.equal(draw.node, drawn[0])
  assert.equal(models.drawsOf(loaded).rowed.length, 0, 'none of its own')
})

test('a model moved, or a node of it, has its rows written and sent once before the frame', () => {
  const models = createWorldModels(createWorldRanks())
  const { loaded, drawn } = loadedModel([{ meshes: 0 }])
  const scene = new Object3D()
  scene.add(loaded)
  scene.updateMatrixWorld(true)
  const [source] = models.drawsOf(loaded).rowed
  const poses = createWorldPoses(),
    sent: unknown[] = []
  const send = eachRun((rows, from, to) => void sent.push([rows, from, to]))
  loaded.position.set(0, 0, 7)
  poses.moved(loaded)
  poses.apply(scene, new Map(), models, send)
  assert.deepEqual([...source.rows.matrices.slice(12, 15)], [0, 0, 7])
  assert.deepEqual(sent, [[source.rows, 0, 0]])
  drawn[0].position.set(1, 0, 0)
  poses.moved(loaded)
  poses.apply(scene, new Map(), models, send)
  assert.deepEqual([...source.rows.matrices.slice(12, 15)], [1, 0, 7])
  assert.equal(sent.length, 2)
})

test('a node hidden in one placement parks its meshes’ rows there alone, and tells its cells', () => {
  // The Organiser's eye on one Hero's arm: the decor Hero of the same manifest keeps its own.
  const models = createWorldModels(createWorldRanks())
  const told: (ReadonlySet<Object3D> | undefined)[] = []
  const cells = {
    pose() {},
    show: (_: boolean, hides?: ReadonlySet<Object3D>) => void told.push(hides),
    placement: () => cells,
  }
  const { loaded, drawn } = loadedModel([{ meshes: 0 }, { meshes: 1 }], { partitions: [cells] })
  drawn[1].name = 'arm'
  const again = placeModel(loaded)
  const { rowed } = models.drawsOf(loaded)
  models.place(again)
  loaded.getObjectByName('arm')!.visible = false
  models.pose(loaded, true)
  models.pose(again, true)
  const live = (at: number) => [...rowed[at].rows.live.slice(0, 2)]
  assert.deepEqual(
    [live(0), live(1)],
    [
      [1, 1],
      [0, 1],
    ],
    'its arm parked in the first alone',
  )
  assert.deepEqual([told[0]?.has(drawn[1]), told[1]?.has(drawn[1])], [true, false])
  assert.equal(drawn[1].visible, true, 'the graph its placements share is left')
  loaded.getObjectByName('arm')!.visible = true
  models.pose(loaded, true)
  assert.deepEqual(live(1), [1, 1], 'drawn again once shown')
})

test('a placement’s cells read its own poses of their core parents and its objects of streamed meshes', () => {
  const models = createWorldModels(createWorldRanks())
  type Posed = [unknown, number, (node: Object3D) => unknown, { object(mesh: object): object }]
  const posed: Posed[] = []
  const cells = {
    pose: (...args: Posed) => void posed.push(args),
    show() {},
    placement: () => cells,
  }
  const { loaded, drawn, source } = loadedModel([{ meshes: 0 }], { partitions: [cells] })
  const again = placeModel(loaded)
  models.place(loaded)
  models.place(again)
  drawn[0].name = 'core'
  const core = again.getObjectByName('core')!
  core.position.set(0, 4, 0)
  writeModelNode(core)
  const [[, , mine, ours], [, rank, theirs, objects]] = posed
  assert.equal(rank, 1)
  assert.equal(mine(drawn[0]), undefined, 'the first placement’s core node at its file’s')
  assert.equal((theirs(drawn[0]) as Float64Array)[13], 4, 'the second’s where it poses it')
  assert.equal(source.position.y, 0)
  assert.notEqual(objects.object(drawn[0]), drawn[0], 'its own object of a streamed mesh')
  assert.notEqual(ours.object(drawn[0]), objects.object(drawn[0]), 'each placement its own')
})
