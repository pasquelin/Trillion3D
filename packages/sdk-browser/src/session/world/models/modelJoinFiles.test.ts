// The caches whose meshes' fields and imprints a world has its session follow (`modelJoin.ts`,
// `followFiles`): each record the scene draws, once whatever its placements, at its rank — the one
// the session opened on and every one joined since —, let go with its last placement (#1807).
import test from 'node:test'
import assert from 'node:assert/strict'
import { placeModel } from './loadedModel.ts'
import { joinWorld, model } from './modelJoin.fixture.ts'

/** A world whose session says which ranks it is told to follow. */
function followingWorld() {
  const world = joinWorld(),
    told: number[][] = []
  world.session.followMeshFiles = (files) => {
    told.push(files.map(({ offset }) => offset))
    world.calls.push('files')
  }
  const reconcile = () => world.joins.reconcile(world.members, world.session)
  return { ...world, told, reconcile }
}

test('a model that joins has its files read as its join begins, none waited for', async () => {
  const { add, reconcile, joins, told, calls } = followingWorld()
  joins.opened([])
  add(model(2))
  reconcile()
  assert.deepEqual([told, calls[0]], [[[0]], 'files'])
  add(model(1))
  reconcile()
  assert.deepEqual(told.at(-1), [0, 2], 'the second after the first’s two meshes')
  await joins.flying
  reconcile()
  assert.equal(told.length, 2, 'the same models: nothing told')
})

test('every model a session opens on is followed, not the first alone', () => {
  const { add, reconcile, joins, members, told } = followingWorld()
  for (const count of [1, 1]) add(model(count))
  joins.opened(members)
  reconcile()
  assert.deepEqual(told, [[0, 1]])
  joins.opened(members)
  reconcile()
  assert.deepEqual(told.at(-1), [0, 1], 'the session opened after reads them for itself')
})

test('two placements read one file, let go with the last one destroyed', async () => {
  const { add, reconcile, joins, scene, told } = followingWorld()
  joins.opened([])
  const first = model(1)
  add(first)
  reconcile()
  const second = placeModel(first)
  add(second)
  reconcile()
  await joins.flying
  assert.deepEqual(told, [[0]])
  first.destroy()
  reconcile()
  scene.remove(second)
  reconcile()
  assert.deepEqual(told, [[0]], 'one that left the scene keeps its place, and them')
  second.destroy()
  reconcile()
  assert.deepEqual(told, [[0], []])
})
