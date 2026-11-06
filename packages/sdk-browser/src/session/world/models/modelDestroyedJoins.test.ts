// A placement destroyed while its join runs: nothing of it placed once forgotten, the cells its
// join primed given back once primed, its rank held until the join ends — across an opening too.
import test from 'node:test'
import assert from 'node:assert/strict'
import { placeModel, placementIndex } from './loadedModel.ts'
import { joined, joinWorld } from './modelJoin.fixture.ts'
import { loadedModel, meshLinks } from './models.fixture.ts'

test('a placement destroyed while it joins writes nothing, and is forgotten by the next reconcile', async () => {
  const { models, joins, session, members, add, first, said } = await joined()
  const second = placeModel(first)
  add(second)
  joins.reconcile(members, session)
  // Its record's join awaited first: it is destroyed before its rows are written.
  second.destroy()
  members.delete(second)
  await joins.flying
  assert.deepEqual(said, [], 'nothing refused: no world of it read')
  const held = placeModel(first)
  assert.equal(placementIndex(held), 2, 'its rank kept until its world forgets it')
  joins.reconcile(members, session)
  assert.equal(models.drawsOf(first).rowed[0]!.rows.live[1] ?? 0, 0)
  assert.equal(placementIndex(placeModel(first)), 1, 'its rank given back')
})

test('a join forgotten before it resumes places nothing of the model', async () => {
  const { models, joins, session, members, add, first, calls } = await joined()
  const second = placeModel(first)
  add(second)
  joins.reconcile(members, session)
  // Destroyed and forgotten while its join awaits its record's.
  second.destroy()
  members.delete(second)
  joins.reconcile(members, session)
  await joins.flying
  assert.ok(!calls.includes('prepare under growth'), 'no cell of it primed')
  assert.equal(models.drawsOf(first).rowed[0]!.rows.live[1] ?? 0, 0)
  assert.equal(placementIndex(placeModel(first)), 1, 'its rank given back once')
  assert.equal(placementIndex(placeModel(first)), 2)
})

test('destroyed while its cells are primed, they are given back once primed, the model forgotten', async () => {
  const { joins, session, members, add, first, calls } = await joined()
  let primed!: () => void
  session.preparePartitions = () => new Promise<void>((done) => (primed = done))
  const second = placeModel(first)
  add(second)
  joins.reconcile(members, session)
  await new Promise((done) => setImmediate(done))
  second.destroy()
  members.delete(second)
  // Forgotten while its cells are primed at its rank: that rank is no other placement's yet.
  joins.reconcile(members, session)
  assert.equal(placementIndex(placeModel(first)), 2, 'its rank held while its join runs')
  primed()
  await joins.flying
  assert.deepEqual(calls.slice(-2), ['follow', 'leave'], 'followed to be left: closed')
  assert.equal(placementIndex(placeModel(first)), 1)
})

test('a join running across an opening owes the rank of its model, destroyed, until it ends', async () => {
  const { joins, session, members, add, first } = await joined()
  let primed!: () => void
  session.preparePartitions = () => new Promise<void>((done) => (primed = done))
  const second = placeModel(first)
  add(second)
  joins.reconcile(members, session)
  await new Promise((done) => setImmediate(done))
  joins.opened(members)
  second.destroy()
  joins.reconcile(members, session)
  assert.equal(placementIndex(placeModel(first)), 2, 'held while its join runs')
  primed()
  await joins.flying
  assert.equal(placementIndex(placeModel(first)), 1)
})

test('a join ending on a session closed since gives nothing to the next one, the rank all the same', async () => {
  const { joins, session, members, add, first, calls } = await joined()
  let primed!: () => void
  const older = {
    ...session,
    preparePartitions: () => new Promise<void>((done) => (primed = done)),
  }
  const second = placeModel(first)
  add(second)
  joins.reconcile(members, older)
  await new Promise((done) => setImmediate(done))
  // The world opens again on another session; the placement is destroyed, and its old join ends
  // before the next session reconciles.
  joins.opened(members)
  second.destroy()
  calls.length = 0
  primed()
  await joins.flying
  const next = { ...session, followPartitions: () => void calls.push('next follow') }
  joins.reconcile(members, next)
  assert.ok(!calls.includes('follow'), 'the old session’s cells went with it')
  assert.ok(!calls.includes('next follow'), 'none handed to the next')
  assert.equal(placementIndex(placeModel(first)), 1)
})

test('two joins of a placement across an opening hold its rank until both end', async () => {
  const { joins, session, members, add, first } = await joined()
  const gates: (() => void)[] = []
  session.preparePartitions = () => new Promise<void>((done) => void gates.push(done))
  const second = placeModel(first)
  add(second)
  joins.reconcile(members, session)
  await new Promise((done) => setImmediate(done))
  // It leaves, the world opens again without it, and it comes back: a second join begins.
  members.delete(second)
  joins.opened(members)
  members.add(second)
  joins.reconcile(members, session)
  await new Promise((done) => setImmediate(done))
  gates.shift()!()
  await new Promise((done) => setImmediate(done))
  second.destroy()
  joins.reconcile(members, session)
  assert.equal(placementIndex(placeModel(first)), 2, 'a join still primes at its rank')
  gates.shift()!()
  await joins.flying
  assert.equal(placementIndex(placeModel(first)), 1)
})

test('a placement destroyed while it waits for its record’s refused join is said nothing of', async () => {
  const world = joinWorld('no room')
  const first = loadedModel(meshLinks(1)).loaded
  world.add(first)
  world.joins.opened([])
  world.joins.reconcile(world.members, world.session)
  const second = placeModel(first)
  world.add(second)
  world.joins.reconcile(world.members, world.session)
  second.destroy()
  await world.joins.flying
  assert.deepEqual(
    world.said.map(([what]) => what),
    [`the model ${first.record.manifestUrl}`],
    'the record’s refusal alone',
  )
})

test('the placement carrying its record’s join, destroyed, still has the record’s refusal said', async () => {
  const world = joinWorld('no room')
  const first = loadedModel(meshLinks(1)).loaded
  world.add(first)
  world.joins.opened([])
  world.joins.reconcile(world.members, world.session)
  first.destroy()
  await world.joins.flying
  assert.deepEqual(world.said, [[`the model ${first.record.manifestUrl}`, 'no room']])
})

test('a placement of no partition, destroyed while it joins, gives no cell back', async () => {
  const world = joinWorld()
  const first = loadedModel(meshLinks(1)).loaded
  world.add(first)
  world.joins.opened([])
  world.joins.reconcile(world.members, world.session)
  await world.joins.flying
  const second = placeModel(first)
  world.add(second)
  world.joins.reconcile(world.members, world.session)
  second.destroy()
  world.calls.length = 0
  await world.joins.flying
  world.joins.reconcile(world.members, world.session)
  assert.deepEqual(world.calls, [])
  assert.equal(placementIndex(placeModel(first)), 1)
})
