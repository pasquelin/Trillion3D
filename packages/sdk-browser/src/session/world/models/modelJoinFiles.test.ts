// The caches whose meshes' fields and imprints a world has its session follow (`modelJoin.ts`,
// `followFiles`): each record the scene draws, once whatever its placements, at its rank — the one
// the session opened on and every one joined since —, let go with its last placement (#1807).
import test from 'node:test'
import assert from 'node:assert/strict'
import { placeModel } from './loadedModel.ts'
import { joinWorld, model } from './modelJoin.fixture.ts'

/** A world whose session says which ranks it is told to follow. */
function followingWorld(refusal?: string) {
  const world = joinWorld(refusal),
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

test('a model destroyed keeps its files while it is drawn, till what replaces it is', async () => {
  const { joins, members, scene, session, told, list } = followingWorld()
  joins.opened([])
  const [left, came] = [model(1), model(1)]
  // Listed without the fixture's watch: the world tells the joins of a leaver once it lets it go.
  scene.add(left)
  members.add(left)
  joins.reconcile(members, session)
  await joins.flying
  members.delete(left)
  left.destroy()
  scene.add(came)
  list(came)
  joins.reconcile(members, session, (loaded) => loaded === left)
  assert.equal(joins.shown(left), true)
  assert.deepEqual(told.at(-1), [0, 1], 'both light the scene')
  joins.told(left)
  joins.reconcile(members, session)
  assert.deepEqual(told.at(-1), [1])
})

test('a session is told once even that it draws no model: the one it opened on is let go', () => {
  const { add, reconcile, joins, members, told } = followingWorld()
  const only = model(1)
  add(only)
  joins.opened(members)
  only.destroy()
  reconcile()
  reconcile()
  assert.deepEqual(told, [[]])
})

test('a model the session refuses has its files let go at once, and never read again', async () => {
  const { add, reconcile, joins, told } = followingWorld('refused')
  joins.opened([])
  add(model(1))
  reconcile()
  await joins.flying
  assert.deepEqual(told, [[0], []])
  reconcile()
  assert.deepEqual(told, [[0], []])
})

test('a model whose place cannot be made is refused alone: the others join and are followed', async () => {
  const { add, reconcile, joins, models, told } = followingWorld()
  joins.opened([])
  const [broken, sound] = [model(1), model(1)],
    drawsOf = models.drawsOf
  models.drawsOf = (loaded) => {
    if (loaded === broken) throw new Error('no place')
    return drawsOf(loaded)
  }
  add(broken)
  add(sound)
  assert.doesNotThrow(reconcile)
  await joins.flying
  assert.equal(joins.shown(sound), true)
  assert.deepEqual(told.at(-1), [0])
})
