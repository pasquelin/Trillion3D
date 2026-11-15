// A model the scene gains joins the running session by the functions the open runs on its content:
// its cells first, then each source, one after the other; one the scene loses is parked, one it
// takes back is drawn again; one the session cannot take is said by name. The session is never
// asked to open again: no cause of a reopen is left but a lost device and an option.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Group } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { keepWorldRoots, placeModel, placementIndex } from './loadedModel.ts'
import { loadedModel, meshLinks } from './models.fixture.ts'
import { joinWorld } from './modelJoin.fixture.ts'
import { SESSION_CLOSED } from '../../../placement/engineSceneUpdates.ts'

/** A model of `count` meshes (`loadedModel`). */
const model = (count: number, partitions: object[] = []) =>
  loadedModel(meshLinks(count), { partitions }).loaded

const flush = () => new Promise((resolve) => setImmediate(resolve))

test('a model the scene gains is handed to the session, its cells first, then each source', async () => {
  const { joins, session, calls, members, add } = joinWorld()
  joins.opened([])
  const loaded = model(2, [{ pose() {}, show() {} }])
  add(loaded)
  joins.reconcile(members, session)
  assert.ok(joins.flying, 'a join is in flight until the session has taken it')
  await joins.flying
  assert.deepEqual(calls, ['prepare', 'add 0/0', 'add 1/1', 'follow'])
  assert.equal(joins.flying, undefined)
})

test('a model the session was opened with is never handed to it again', async () => {
  const { joins, session, calls, members, add } = joinWorld()
  const loaded = model(2)
  add(loaded)
  joins.opened(members)
  joins.reconcile(members, session)
  assert.deepEqual([joins.flying, calls], [undefined, []])
})

test('no session, no join: the next opening takes the model', () => {
  const { joins, calls, members, add } = joinWorld()
  joins.opened([])
  add(model(1))
  joins.reconcile(members, undefined)
  assert.deepEqual([joins.flying, calls], [undefined, []])
})

test('a model the scene loses is parked, its cells let go, and drawn again when it comes back', () => {
  const { joins, session, calls, members, add, scene, models } = joinWorld()
  const loaded = model(2, [{ pose() {}, show() {} }])
  add(loaded)
  joins.opened(members)
  const { rowed } = models.drawsOf(loaded)
  scene.updateMatrixWorld(true)
  models.pose(loaded, true)
  assert.deepEqual(
    rowed.map(({ rows }) => rows.live[0]),
    [1, 1],
  )
  members.delete(loaded)
  scene.remove(loaded)
  joins.reconcile(members, session)
  assert.deepEqual(
    rowed.map(({ rows }) => rows.live[0]),
    [0, 0],
    'its rows are down',
  )
  assert.deepEqual(calls, ['leave'])
  joins.reconcile(members, session)
  assert.deepEqual(calls, ['leave'], 'parked once')
  add(loaded)
  joins.reconcile(members, session)
  assert.deepEqual(calls, ['leave', 'follow'], 'its cells are followed again')
  assert.deepEqual(
    rowed.map(({ rows }) => rows.live[0]),
    [1, 1],
    'its rows are up',
  )
})

test('a model none of whose sources the session takes is refused by name, not handed again, and no reopen is asked', async () => {
  const { joins, session, said, calls, members, add } = joinWorld('an address of two pages')
  joins.opened([])
  add(model(2))
  joins.reconcile(members, session)
  await joins.flying
  assert.deepEqual(calls, ['add 0/0', 'add 1/1'], 'every source asked: none taken')
  assert.equal(said.length, 1)
  assert.match(said[0][0], /^the model file:\/\/\/cache\/manifest\.json/)
  assert.equal(said[0][1], 'an address of two pages')
  joins.reconcile(members, session)
  await flush()
  assert.equal(calls.length, 2, 'refused models wait for the next opening, not for each frame')
  assert.equal(said.length, 1, 'said once')
})

test('a source the session refuses is said by name and left out: the rest of the model joins, its world DAG drawn and its cells followed', async () => {
  const { joins, session, said, calls, members, add } = joinWorld()
  joins.opened([])
  // Its second mesh is one the session does not take — a page its batches did not hold, once.
  session.addPlacements = (source, primitive) => (
    calls.push(`add ${source.mesh}/${primitive.mesh}`),
    Promise.resolve(source.mesh === 1 ? 'a page wider than the draw batches' : undefined)
  )
  session.addWorldRoots = async () => void calls.push('world')
  const loaded = model(3, [{ pose() {}, show() {} }])
  keepWorldRoots(loaded, [{ dag: undefined, drawnAs() {} } as never])
  add(loaded)
  joins.reconcile(members, session)
  await joins.flying
  assert.deepEqual(calls, ['prepare', 'add 0/0', 'add 1/1', 'add 2/2', 'world', 'follow'])
  assert.deepEqual(said, [
    [`the mesh 1/0 of ${loaded.record.manifestUrl}`, 'a page wider than the draw batches'],
  ])
  assert.equal(await joins.record(loaded.record), true, 'the session holds it')
  joins.reconcile(members, session)
  await flush()
  assert.equal(calls.length, 6, 'joined once: not handed again')
})

test('a model refused whole once its cells were primed hands them back to the session; refused before, it hands nothing back', async () => {
  const { joins, session, said, calls, members, add } = joinWorld('no room')
  joins.opened([])
  add(model(1, [{ pose() {}, show() {} }]))
  joins.reconcile(members, session)
  await joins.flying
  assert.equal(said.length, 1, 'refused whole')
  assert.deepEqual(calls, ['prepare', 'add 0/0', 'leave'], 'the cells it primed handed back')
  // Its cells thrown as they were primed: none placed, none handed back.
  const thrown = joinWorld()
  thrown.joins.opened([])
  thrown.session.preparePartitions = () => Promise.reject(new Error('no room for its cells'))
  thrown.add(model(1, [{ pose() {}, show() {} }]))
  thrown.joins.reconcile(thrown.members, thrown.session)
  await thrown.joins.flying
  assert.equal(thrown.said.length, 1, 'refused whole')
  assert.deepEqual(thrown.calls, [], 'nothing handed back')
})

test('a refused model whose hand-back of its primed cells is refused is asked again at the next reconcile, the refusal said once', async () => {
  const { joins, session, said, calls, members, add } = joinWorld('no room')
  let busy = true
  session.leavePartitions = () => {
    if (busy) throw new Error('a capture under way')
    calls.push('leave')
  }
  joins.opened([])
  add(model(1, [{ pose() {}, show() {} }]))
  joins.reconcile(members, session)
  await joins.flying
  assert.equal(said.length, 1, 'refused whole, the hand-back never said as a refusal')
  assert.deepEqual(calls, ['prepare', 'add 0/0'])
  busy = false
  joins.reconcile(members, session)
  assert.deepEqual(calls, ['prepare', 'add 0/0', 'leave'], 'owed, and given back')
  joins.reconcile(members, session)
  assert.equal(calls.length, 3, 'once')
})

test('a model the session refused, destroyed, has the cells its join primed hidden', async () => {
  const { joins, session, members, add } = joinWorld('no room')
  joins.opened([])
  const shown: boolean[] = []
  const loaded = model(1, [{ pose() {}, show: (on: boolean) => void shown.push(on) }])
  add(loaded)
  joins.reconcile(members, session)
  await joins.flying
  loaded.destroy()
  assert.equal(shown.at(-1), false, 'hidden')
})

test('a model whose join a closing session ended is said by no one, the next opening taking it; a throw under a live session is a refusal', async () => {
  const lost = () => Promise.reject(new Error('WEBGPU_LOST'))
  const ends: [string, (session: ReturnType<typeof joinWorld>['session']) => void, number][] = [
    ['its source answered closed', (s) => (s.addPlacements = async () => SESSION_CLOSED), 0],
    [
      'its cells thrown by a lost device',
      (s) => ((s.preparePartitions = lost), (s.stopped = () => true)),
      0,
    ],
    ['its cells thrown, the session live', (s) => (s.preparePartitions = lost), 1],
    ['its world DAG answered closed', (s) => (s.addWorldRoots = async () => SESSION_CLOSED), 0],
  ]
  for (const [what, end, refused] of ends) {
    const { joins, session, said, members, add } = joinWorld()
    joins.opened([])
    end(session)
    const loaded = model(1, [{ pose() {}, show() {} }])
    // A world DAG its load kept, drawn by no cut of the proof's.
    keepWorldRoots(loaded, [{ dag: undefined, drawnAs() {} } as never])
    add(loaded)
    joins.reconcile(members, session)
    await joins.flying
    assert.equal(said.length, refused, what)
  }
})

test('a session that follows no partition refuses a model with cells, by name', async () => {
  const { joins, session, said, members, add } = joinWorld()
  joins.opened([])
  delete session.preparePartitions
  add(model(1, [{ pose() {}, show() {} }]))
  joins.reconcile(members, session)
  await joins.flying
  assert.match(said[0][1], /follows no partition/)
})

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

test('the cells of a placement are shown as its world writes its model: hidden with it', async () => {
  const { joins, session, members, scene, models } = joinWorld()
  joins.opened([])
  const told: boolean[] = []
  const loaded = model(1, [{ pose() {}, show: (shown: boolean) => void told.push(shown) }])
  const group = new Group()
  group.add(loaded)
  scene.add(group)
  members.add(loaded)
  joins.reconcile(members, session)
  await joins.flying
  assert.equal(told.at(-1), true, 'joined shown')
  // The world writes the model hidden — it, or a node above it, no longer visible.
  models.pose(loaded, false)
  assert.equal(told.at(-1), false)
  models.pose(loaded, true)
  assert.equal(told.at(-1), true)
})

test('copies whose cell lands while their model stays as it stood — lost by the scene, destroyed — are not written: nothing reads it', async () => {
  const { joins, session, members, scene, models } = joinWorld()
  const loaded = model(1)
  scene.add(loaded)
  members.add(loaded)
  joins.reconcile(members, session)
  await joins.flying
  members.delete(loaded)
  loaded.destroy()
  models.joinCells = (_grow, landed) => landed(loaded as never)
  assert.doesNotThrow(() => joins.reconcile(members, session, (kept) => kept === loaded))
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
