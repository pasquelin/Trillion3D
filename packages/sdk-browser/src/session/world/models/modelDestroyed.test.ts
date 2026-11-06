// A placement of a model destroyed never comes back: its world is never read again — its cells
// stand hidden where they last stood until the world forgets it —, its rows go down, its cells are
// given back, the world holds nothing of it, and its rank is the next placement's.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  modelPartitions,
  placeModel,
  placementIndex,
  releasePlacement,
  watchPlacement,
} from './loadedModel.ts'
import { loadedModel, meshLinks } from './models.fixture.ts'
import { cells, joined } from './modelJoin.fixture.ts'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { createWorldModels } from './models.ts'
import { createWorldPoses } from '../poses/poses.ts'
import { createWorldRanks } from '../ranks.ts'
import { eachRun } from '../poses/rowRuns.fixture.ts'

test('a placement destroyed is forgotten: rows down, cells given back, its rank the next one’s', async () => {
  const { models, joins, session, members, add, first, calls } = await joined()
  const second = placeModel(first)
  second.position.set(5, 0, 0)
  add(second)
  joins.reconcile(members, session)
  await joins.flying
  const rows = models.drawsOf(first).rowed[0]!.rows
  assert.deepEqual([placementIndex(second), rows.live[1]], [1, 1])
  // Destroyed: the scene no longer holds it, and no read of its world throws.
  second.destroy()
  members.delete(second)
  calls.length = 0
  joins.reconcile(members, session)
  assert.equal(rows.live[1], 0, 'its row parked')
  assert.deepEqual(
    calls.filter((call) => call === 'leave'),
    ['leave'],
    'its cells given back',
  )
  // Never parked, never drawn again: the next reconcile has nothing of it.
  joins.reconcile(members, session)
  assert.deepEqual(
    calls.filter((call) => call === 'leave'),
    ['leave'],
    'once',
  )
  // The next placement takes its rank, and its row: no row grown for a placement gone.
  const third = placeModel(first)
  assert.equal(placementIndex(third), 1)
  assert.equal(placementIndex(placeModel(first)), 2, 'none freed, the next rank')
  assert.equal(placementIndex(first), 0, 'the first keeps its own')
})

test('the cells of a placement destroyed stand hidden where they last stood, its world unread', async () => {
  const { models, first } = await joined()
  const second = placeModel(first)
  second.position.set(5, 0, 0)
  second.updateWorldMatrix(true, false)
  models.place(second)
  const [placed] = modelPartitions(second) as unknown as ReturnType<typeof cells>[]
  const world = placed!.told.world!
  assert.equal(world()[12], 5)
  second.destroy()
  assert.equal(world()[12], 5, 'where it last stood')
  assert.equal(placed!.told.shown.at(-1), false, 'hidden')
})

test('a rank is given back once, by the destroy alone, whatever asks it again', () => {
  const first = loadedModel(meshLinks(1)).loaded
  const second = placeModel(first)
  releasePlacement(second)
  assert.equal(placementIndex(second), 1, 'a placement standing keeps its rank')
  watchPlacement(second, () => true)
  second.destroy()
  releasePlacement(second)
  releasePlacement(second)
  assert.deepEqual([placementIndex(placeModel(first)), placementIndex(placeModel(first))], [1, 2])
  releasePlacement(first)
  assert.equal(placementIndex(first), 0, 'the first keeps rank 0')
})

test('forgotten, its rows are sent the session before the next frame, its world unread', () => {
  const models = createWorldModels(createWorldRanks())
  const first = loadedModel(meshLinks(1)).loaded,
    second = placeModel(first)
  models.place(first)
  models.place(second)
  // A world draws it: it owes its rank's release until it forgets it.
  watchPlacement(second, () => true)
  second.destroy()
  const poses = createWorldPoses()
  poses.forgetModel(models, second)
  const sent: number[][] = []
  poses.apply(
    new Object3D(),
    new Map(),
    models,
    eachRun((_, from, to) => void sent.push([from, to])),
  )
  assert.deepEqual(sent, [[1, 1]])
})

test('destroyed while no session runs, or before any world drew it, its rank is given back', async () => {
  const { models, joins, session, members, add, first } = await joined()
  const second = placeModel(first)
  add(second)
  joins.reconcile(members, session)
  await joins.flying
  // The session is gone — a lost device, an option —: the world forgets it all the same.
  second.destroy()
  members.delete(second)
  joins.reconcile(members)
  assert.equal(models.drawsOf(first).rowed[0]!.rows.live[1], 0, 'its row hidden')
  const third = placeModel(first)
  assert.equal(placementIndex(third), 1, 'its rank given back')
  // Placed and destroyed before any world gave it rows: given back at its destroy.
  third.destroy()
  assert.equal(placementIndex(placeModel(first)), 1)
})

test('a session that opens forgets the models destroyed since the last reconcile first', async () => {
  const { joins, session, members, add, first } = await joined()
  const second = placeModel(first)
  add(second)
  joins.reconcile(members, session)
  await joins.flying
  second.destroy()
  members.delete(second)
  joins.opened(members)
  assert.equal(placementIndex(placeModel(first)), 1, 'its rank given back')
})

test('a session that closes lets go of the cells it holds of a model destroyed, before the next reads the rows', async () => {
  const { joins, session, members, add, first } = await joined()
  const second = placeModel(first),
    kept = placeModel(first)
  ;[second, kept].forEach(add)
  joins.reconcile(members, session)
  await joins.flying
  second.destroy()
  members.delete(second)
  const told = (model: typeof first) =>
    (modelPartitions(model) as unknown as ReturnType<typeof cells>[]).map((one) => one.told.closed)
  joins.opened(members)
  assert.deepEqual([told(second), told(kept)], [[1], [0]], 'the destroyed alone')
})

test('a placement destroyed while a session opens on it is handed to that session, never parked untold', async () => {
  const { joins, session, members, add, first, calls } = await joined()
  const second = placeModel(first)
  add(second)
  joins.reconcile(members, session)
  await joins.flying
  // The plan of a session that opens on both; the placement is destroyed, and a frame runs
  // before the session opened.
  joins.opened(members)
  second.destroy()
  members.delete(second)
  calls.length = 0
  joins.reconcile(members)
  const [own] = modelPartitions(second) as unknown as ReturnType<typeof cells>[]
  assert.deepEqual([own.told.closed, calls], [0, []], 'kept for the session that follows them')
  joins.reconcile(members, session)
  assert.deepEqual(calls, ['leave'], 'its first reconcile takes them back')
})

test('a node above it destroyed tells its world as its own destroy does', async () => {
  const { joins, session, members, scene, first, calls, list } = await joined()
  const group = new Object3D(),
    second = placeModel(first)
  scene.add(group)
  group.add(second)
  list(second)
  joins.reconcile(members, session)
  await joins.flying
  calls.length = 0
  group.destroy()
  assert.equal(members.has(second), false, 'dropped from the members at once')
  joins.reconcile(members, session)
  await joins.flying
  assert.deepEqual(calls, ['leave'], 'its cells given back, nothing joined')
  assert.equal(placementIndex(placeModel(first)), 1, 'forgotten, its rank given back')
})

test('a placement two worlds drew gives its rank back once both forgot it', () => {
  const first = loadedModel(meshLinks(1)).loaded,
    second = placeModel(first)
  const told: string[] = []
  watchPlacement(second, () => told.push('a') > 0)
  watchPlacement(second, () => told.push('b') > 0)
  second.destroy()
  assert.deepEqual(told, ['a', 'b'], 'each world told at once')
  releasePlacement(second)
  assert.equal(placementIndex(placeModel(first)), 2, 'one world still holds its row')
  releasePlacement(second)
  assert.equal(placementIndex(placeModel(first)), 1)
})

test('a placement that left the scene, its session opened again, then destroyed, is forgotten', async () => {
  const { joins, session, members, add, first } = await joined()
  const second = placeModel(first)
  add(second)
  joins.reconcile(members, session)
  await joins.flying
  members.delete(second)
  joins.reconcile(members, session)
  joins.opened(members)
  second.destroy()
  joins.reconcile(members, session)
  assert.equal(placementIndex(placeModel(first)), 1)
})

test('a placement a session opened with tells that world of its destroy', async () => {
  const { joins, session, members, add, first, models, scene } = await joined()
  const second = placeModel(first)
  add(second)
  // The opening writes its rows, as `contents.plan` does, and holds it.
  scene.updateMatrixWorld(true)
  models.place(second)
  models.pose(second, true)
  joins.opened(members)
  const rows = models.drawsOf(first).rowed[0]!.rows
  assert.equal(rows.live[1], 1)
  second.destroy()
  members.delete(second)
  joins.reconcile(members, session)
  assert.equal(rows.live[1], 0, 'its row hidden by the world it told')
  assert.equal(placementIndex(placeModel(first)), 1)
})

test('its rows are hidden at its destroy, before any reconcile', async () => {
  const { models, joins, session, members, add, first } = await joined()
  const second = placeModel(first)
  add(second)
  joins.reconcile(members, session)
  await joins.flying
  const rows = models.drawsOf(first).rowed[0]!.rows
  assert.equal(rows.live[1], 1)
  second.destroy()
  assert.equal(rows.live[1], 0)
})

test('a session refusing its cells now keeps its rank until it takes them, asked again', async () => {
  const { joins, session, members, add, first, calls } = await joined()
  const second = placeModel(first)
  add(second)
  joins.reconcile(members, session)
  await joins.flying
  const leave = session.leavePartitions!
  session.leavePartitions = () => {
    throw new Error('a capture is under way')
  }
  second.destroy()
  joins.reconcile(members, session)
  assert.equal(placementIndex(placeModel(first)), 2, 'its cells still stand at its rank')
  session.leavePartitions = leave
  calls.length = 0
  joins.reconcile(members, session)
  assert.deepEqual(calls, ['leave'], 'its cells given back once the session takes them')
  assert.equal(placementIndex(placeModel(first)), 1, 'then its rank')
})

test('the cells a session refused go with it when the world opens again: the rank comes back', async () => {
  const { joins, session, members, add, first } = await joined()
  const second = placeModel(first)
  add(second)
  joins.reconcile(members, session)
  await joins.flying
  session.leavePartitions = () => {
    throw new Error('a capture is under way')
  }
  second.destroy()
  joins.reconcile(members, session)
  joins.opened(members)
  const third = placeModel(first)
  assert.equal(placementIndex(third), 1)
})
