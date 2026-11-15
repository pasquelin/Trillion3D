// A placement of a record the session holds joins the running session by a row alone — no source,
// primitive, page nor image handed again, its cells placed under the session's growth on the rows
// they share — and leaves alone; a record a closing session refused is held by the session opened
// meanwhile, which a placement of it joins by a row too.
import test from 'node:test'
import assert from 'node:assert/strict'
import { placeModel, placementIndex } from './loadedModel.ts'
import { joinWorld, model } from './modelJoin.fixture.ts'

test('a placement of a record the session holds adds a row alone, and leaves alone', async () => {
  const { joins, session, calls, members, add, scene, models } = joinWorld()
  joins.opened([])
  const first = model(2)
  add(first)
  joins.reconcile(members, session)
  await joins.flying
  // The same manifest placed again: the same record, read once — its graph, images and pages.
  const second = placeModel(first)
  assert.deepEqual([second.record === first.record, placementIndex(second)], [true, 1])
  assert.equal(placementIndex(placeModel(second)), 2, 'placed from any placement, ranked after')
  second.position.set(100, 0, 0)
  add(second)
  calls.length = 0
  joins.reconcile(members, session)
  await joins.flying
  // No source, primitive, page nor image handed again: each source grows a row, in place.
  assert.deepEqual(calls, ['grow 1→2', 'grow 1→2'])
  const drawn = models.drawsOf(first)
  assert.equal(models.drawsOf(second), drawn, 'one set of sources for every placement')
  scene.updateMatrixWorld(true)
  models.pose(first, true)
  models.pose(second, true)
  const rows = drawn.rowed[0].rows,
    x = (row: number) => rows.matrices[16 * row + 12]
  assert.deepEqual(
    [x(0), x(1), rows.live[0], rows.live[1]],
    [0, 100, 1, 1],
    'each at its own world',
  )
  // The second leaves: its row is parked, the first's drawn still.
  members.delete(second)
  scene.remove(second)
  joins.reconcile(members, session)
  assert.deepEqual([rows.live[0], rows.live[1]], [1, 0])
  assert.deepEqual(calls, ['grow 1→2', 'grow 1→2'], 'nothing let go that the first draws')
})

test('the cells of a model placed again are placed under the session’s growth: they share its rows', async () => {
  // Its first placement's cells are placed before their rows are handed to the session; the
  // second's place theirs on those rows, which the session reads already.
  const { joins, session, calls, members, add } = joinWorld()
  joins.opened([])
  const cells = () => ({ pose() {}, show() {}, placement: cells })
  const first = model(1, [cells()])
  add(first)
  joins.reconcile(members, session)
  await joins.flying
  assert.deepEqual(calls, ['prepare', 'add 0/0', 'follow'])
  calls.length = 0
  add(placeModel(first))
  joins.reconcile(members, session)
  await joins.flying
  assert.deepEqual(calls, ['grow 1→2', 'prepare under growth', 'follow'])
})

test("a join the closing session refuses leaves the model's record to the session opened meanwhile, which holds it by its open", async () => {
  const { joins, session, said, calls, members, add } = joinWorld()
  joins.opened([])
  const first = model(1)
  add(first)
  // The session closes while it takes the model — its device lost —, and refuses it once the next
  // one opened on it.
  let refuse!: (reason: string) => void
  const closing = {
    ...session,
    addPlacements: () => new Promise<string | undefined>((settle) => (refuse = settle)),
  }
  joins.reconcile(members, closing)
  joins.opened(members)
  refuse('the session is closed')
  await joins.flying
  assert.equal(await joins.record(first.record), true, 'held by the open')
  assert.deepEqual(said, [], 'nothing said: the session that refused it is gone')
  // A placement of it joins the next session by a row alone, never its record's content again.
  add(placeModel(first))
  joins.reconcile(members, session)
  await joins.flying
  assert.deepEqual(calls, ['grow 1→2'])
})
