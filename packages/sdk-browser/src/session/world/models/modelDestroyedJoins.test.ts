// A placement destroyed while its join runs: nothing of it placed once forgotten, the cells its
// join primed given back once primed, its rank held until the join ends — across an opening too.
import test from 'node:test'
import assert from 'node:assert/strict'
import { modelPartitions, placeModel, placementIndex } from './loadedModel.ts'
import { cells, joined, joinWorld } from './modelJoin.fixture.ts'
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

/** A world whose second placement joins, its cells primed till `primed` is called. */
async function priming() {
  const world = await joined()
  const { joins, session, members, add, first } = world
  const prime = { done: () => {} }
  session.preparePartitions = () => new Promise<void>((done) => (prime.done = done))
  const second = placeModel(first)
  add(second)
  joins.reconcile(members, session)
  await new Promise((done) => setImmediate(done))
  return { ...world, second, primed: () => prime.done() }
}

test('destroyed while its cells are primed, they are given back once primed, the model forgotten', async () => {
  const { joins, session, members, first, calls, second, primed } = await priming()
  second.destroy()
  members.delete(second)
  // Forgotten while its cells are primed at its rank: that rank is no other placement's yet.
  joins.reconcile(members, session)
  assert.equal(placementIndex(placeModel(first)), 2, 'its rank held while its join runs')
  primed()
  await joins.flying
  assert.deepEqual(calls.slice(-1), ['leave'], 'primed, no frame following them: left, closed')
  assert.equal(placementIndex(placeModel(first)), 1)
})

test('a join running across an opening owes the rank of its model, destroyed, until it ends', async () => {
  const { joins, session, members, first, calls, second, primed } = await priming()
  joins.opened(members)
  second.destroy()
  joins.reconcile(members, session)
  assert.equal(placementIndex(placeModel(first)), 2, 'held while its join runs')
  primed()
  await joins.flying
  const left = calls.filter((call) => call === 'leave').length
  assert.equal(left, 1, 'its cells given back once its join placed them, not before')
  assert.equal(placementIndex(placeModel(first)), 1)
})

test('a join ending while a session opens hands its cells to that session, the rank all the same', async () => {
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
  // The session opening follows them — it opened on the placement —: they wait for it.
  const [own] = modelPartitions(second) as unknown as ReturnType<typeof cells>[]
  assert.deepEqual([own.told.closed, calls], [0, []], 'kept for the session opening')
  assert.equal(placementIndex(placeModel(first)), 2, 'its rank too')
  const next = { ...session, followPartitions: () => void calls.push('next follow') }
  joins.reconcile(members, next)
  assert.deepEqual(calls, ['leave'], 'handed to it: it follows them no more')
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

test('a session closing parks no cell given back already', async () => {
  const { joins, members, second, primed, calls } = await priming()
  second.destroy()
  members.delete(second)
  primed()
  await joins.flying
  assert.deepEqual(calls.slice(-1), ['leave'], 'given back as its join ended')
  joins.opened(members)
  const [own] = modelPartitions(second) as unknown as ReturnType<typeof cells>[]
  assert.equal(own.told.closed, 0, 'the session took them: none closed again')
})

/** A model of a record of its own joining `world`'s session, its cells primed till `primed`. */
async function alonePriming(world: ReturnType<typeof joinWorld>) {
  const { joins, session, members, add } = world
  const prime = { done: () => {} }
  session.preparePartitions = () => new Promise<void>((done) => (prime.done = done))
  const lone = loadedModel(meshLinks(1), { partitions: [cells()] }).loaded
  add(lone)
  joins.reconcile(members, session)
  await new Promise((done) => setImmediate(done))
  return { lone, primed: () => prime.done() }
}

test('the cells of a record the next session does not hold are parked untold, never handed to it', async () => {
  const world = await joined()
  const { joins, session, members, calls } = world
  const { lone, primed } = await alonePriming(world)
  // Destroyed; a session opens without it, its join still running.
  lone.destroy()
  members.delete(lone)
  joins.opened(members)
  const [own] = modelPartitions(lone) as unknown as ReturnType<typeof cells>[]
  assert.equal(own.told.closed, 0, 'its join places them still: not closed under it')
  primed()
  await joins.flying
  calls.length = 0
  joins.reconcile(members, session)
  assert.deepEqual([own.told.closed, calls], [1, []], 'parked untold: that session never read them')
})

test('the cells a session primed for a join it then refused are handed back to it, its engine told', async () => {
  const world = joinWorld('no room')
  const { joins, session, members, add, calls } = world
  joins.opened([])
  const lone = loadedModel(meshLinks(1), { partitions: [cells()] }).loaded
  add(lone)
  joins.reconcile(members, session)
  await joins.flying
  assert.ok(calls.includes('prepare'), 'its cells primed before the refusal')
  lone.destroy()
  members.delete(lone)
  calls.length = 0
  joins.reconcile(members, session)
  const [own] = modelPartitions(lone) as unknown as ReturnType<typeof cells>[]
  assert.deepEqual(
    [calls, own.told.closed],
    [['leave'], 0],
    'left through the session that read them',
  )
})

test('a model destroyed and forgotten while its session primes it, then refused, is left through that session', async () => {
  const world = joinWorld('no room')
  const { joins, session, members, calls } = world
  joins.opened([])
  const { lone, primed } = await alonePriming(world)
  lone.destroy()
  members.delete(lone)
  joins.reconcile(members, session)
  calls.length = 0
  primed()
  await joins.flying
  assert.deepEqual(calls.slice(-1), ['leave'], 'the session that primed it hears it leave')
})

test('a close that throws as a session closes is said, cuts nothing short, and is asked again', async () => {
  const { joins, session, members, add, first, said, calls } = await joined()
  const second = placeModel(first)
  add(second)
  joins.reconcile(members, session)
  await joins.flying
  second.destroy()
  members.delete(second)
  const [own] = modelPartitions(second) as unknown as ReturnType<typeof cells>[]
  let fails = 1
  const close = own.close
  own.close = () => {
    if (fails-- > 0) throw new Error('device lost')
    close()
  }
  joins.opened(members)
  assert.equal(said.length, 1, `said: ${said}`)
  assert.equal(own.told.closed, 0, 'not closed yet')
  calls.length = 0
  joins.reconcile(members, session)
  assert.deepEqual(calls.slice(-1), ['leave'], 'asked again: the session that holds it takes it')
})
