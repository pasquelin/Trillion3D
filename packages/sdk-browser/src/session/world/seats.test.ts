// A mesh given another batch — another geometry, another material entry, the copy of an entry it
// shared — is never missing from a frame: it draws from the row it holds until the row it moves to
// draws with every page resident, then from that row alone, the one it left parked in the same
// write. A page that rebuilds it every frame draws the newest row the session joined; a batch the
// session refuses leaves it drawn as it was until the next opening, which hands every moving mesh
// over. A mesh is drawn as far as it will be once its row draws, or once its batch is refused.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { PlacementRows } from '../../placement/rows/rows.ts'
import type { SourceAsked } from '../../placement/engineSceneUpdates.ts'
import type { MaterialEntry } from './materials/materials.ts'
import { createWorldBatches, type Batch, type Seat } from './batches.ts'
import { createWorldRanks } from './ranks.ts'
import { cutOf, wear } from './batches.fixture.ts'
import { LIVE_MS } from './residentWait.ts'

const mesh = () => ({}) as Mesh
const entryOf = (id: number) => ({ id, key: `m${id}`, material: {} }) as unknown as MaterialEntry
const box = cutOf('box')

/** A session that takes every batch handed to it, or refuses it with `refusal`; a row draws all
 *  its pages once its rows are in `drawn`. The rows a mesh moves to are noted as they are written
 *  hidden at its pose (`hidden`). */
function joining(refusal?: string) {
  const drawn = new Set<PlacementRows>()
  const handed: Batch[] = []
  const said: string[] = []
  const hidden: [Mesh, Seat][] = []
  const grow = {
    growsInPlace: () => true,
    growPlacements() {},
    addPlacements: async (source: unknown) => (handed.push(source as Batch), refusal),
    sourceResident: (rows: PlacementRows) => drawn.has(rows),
  }
  const refused = (what: string) => void said.push(what)
  const write = (moved: Mesh, seat: Seat) => void hidden.push([moved, seat])
  const batches = createWorldBatches(() => {}, wear, createWorldRanks(), refused, undefined, write)
  return { batches, grow, drawn, handed, said, hidden }
}

/** `mesh` drawn from the seat it holds, as the world writes a seated row (`contents.ts`). */
function show(batches: ReturnType<typeof createWorldBatches>, mesh: Mesh) {
  const { batch, row } = batches.seats.get(mesh)!
  batch.rows!.live[row] = 1
}

/** A cube drawn from its row in an opened session, then given another material entry: the batch
 *  of the entry handed to the session (`refusal`, its answer), the cube's new row taken. */
function cubeMoved(refusal?: string) {
  const session = joining(refusal)
  const { batches, grow, handed } = session
  const cube = mesh()
  batches.seat(cube, box, entryOf(0))
  batches.reopen()
  show(batches, cube)
  const held = batches.seats.get(cube)!
  assert.equal(batches.seat(cube, box, entryOf(1)), false, 'no row to write yet')
  const joined = batches.join(() => assert.fail('it is drawn from a row already'), grow)
  assert.deepEqual(joined, handed, 'its new batch is handed to the session, nothing seated')
  return { ...session, cube, held }
}

/** Whether `seat`'s row is drawn. */
const live = ({ batch, row }: Seat) => batch.rows!.live[row] === 1

/** The rows drawn among `seats`: each mesh must have exactly one at every step. */
const drawnAmong = (seats: readonly Seat[]) => seats.filter(live).length

test('a mesh given another batch draws from the row it holds until its new row draws', async () => {
  const { batches, grow, drawn, handed, cube, held } = cubeMoved()
  await Promise.resolve()
  const [moved] = handed
  const next = { batch: moved, row: moved.owners.indexOf(cube) }
  assert.ok(next.row >= 0, 'its new row is taken')
  assert.equal(batches.seats.get(cube), held, 'still drawn from the row it holds')
  assert.ok(live(held) && !live(next), 'its new row hidden meanwhile')
  const seated: Mesh[] = []
  const hand = (each: Mesh) => (seated.push(each), show(batches, each))
  for (let frame = 0; frame < 5; frame++)
    assert.equal(
      batches.handOver(hand, grow.sourceResident, 16),
      true,
      'a row waiting on its pages asks a frame',
    )
  assert.deepEqual(seated, [])
  assert.deepEqual(batches.handing(), [cube], 'a wait for the image waits on its hand-over')
  drawn.add(moved.rows!)
  assert.equal(batches.handOver(hand, grow.sourceResident, 16), false)
  assert.deepEqual(seated, [cube], 'handed over once its pages are resident')
  assert.equal(batches.waitsOnHandOver(cube), false, 'and no more once handed over')
  assert.equal(batches.seats.get(cube)!.batch, moved)
  assert.ok(!live(held) && live(next), 'the row it left parked in the same write')
  assert.equal(drawnAmong([held, next]), 1)
  assert.ok(held.batch.free.includes(held.row), 'the row it left is free again')
  assert.equal(batches.moving, false)
})

test('the row a mesh moves to is written at its pose as it is taken, hidden: the camera walks it there for the pages its view asks', async () => {
  const { batches, grow, drawn, handed, hidden, cube, held } = cubeMoved()
  await Promise.resolve()
  const [moved] = handed
  const next = { batch: moved, row: moved.owners.indexOf(cube), waited: 0 }
  assert.ok(next.row >= 0)
  assert.deepEqual(hidden, [[cube, next]], 'written as its batch sized it, before its join')
  assert.ok(!live(next))
  drawn.add(moved.rows!)
  batches.handOver((each) => show(batches, each), grow.sourceResident, 16)
  assert.equal(hidden.length, 1, 'the row it is handed over to is the contents’ to write, shown')
  // Back on the batch it left: its row there, free, is taken at once — written at its pose too.
  assert.equal(batches.seat(cube, box, entryOf(0)), false)
  assert.deepEqual(hidden.at(-1), [cube, { batch: held.batch, row: held.row, waited: 0 }])
})

test('a page rebuilding a mesh every frame draws the newest row the session joined', async () => {
  const { batches, grow, drawn, handed } = joining()
  const shape = mesh()
  batches.seat(shape, cutOf('0'), entryOf(0))
  batches.reopen()
  show(batches, shape)
  const first = batches.seats.get(shape)!
  for (const key of ['1', '2', '3']) {
    batches.seat(shape, cutOf(key), entryOf(0))
    batches.join(() => {}, grow)
  }
  await Promise.resolve()
  const seatOf = (batch: Batch) => ({ batch, row: batch.owners.indexOf(shape) })
  const [one, two, three] = handed.map(seatOf)
  drawn.add(two.batch.rows!)
  const waiting = batches.handOver((each) => show(batches, each), grow.sourceResident, 16)
  assert.equal(batches.seats.get(shape)!.batch, two.batch, 'the newest that draws')
  assert.equal(waiting, true, 'the one after it still waits')
  assert.ok(!live(first) && !live(one) && live(two) && !live(three))
  assert.equal(one.batch.owners.indexOf(shape), -1, 'the one before it let go')
  drawn.add(three.batch.rows!)
  batches.handOver((each) => show(batches, each), grow.sourceResident, 16)
  assert.equal(batches.seats.get(shape)!.batch, three.batch)
  assert.equal(drawnAmong([first, one, two, three]), 1)
})

test('back on the batch it is drawn from, a mesh lets go of the row it waited on', async () => {
  const { batches, handed, cube, held } = cubeMoved()
  await Promise.resolve()
  assert.equal(batches.seat(cube, box, entryOf(0)), false, 'its row is drawn already')
  assert.equal(batches.seats.get(cube), held)
  assert.ok(live(held))
  assert.equal(batches.moving, false, 'nothing waits')
  assert.equal(handed[0].owners.indexOf(cube), -1, 'the row it waited on is let go')
  assert.ok(handed[0].free.length > 0)
})

test('a refused batch is said, its mesh drawn as it was until the next opening', async () => {
  const refusal = 'the device refused the size of the page pool'
  const { batches, grow, drawn, said, handed, cube, held } = cubeMoved(refusal)
  await new Promise((resolve) => setTimeout(resolve))
  assert.deepEqual(said, ['the batch of box/1/0/0/0'])
  drawn.add(handed[0].rows!) // whatever its pages, a refused batch is never drawn
  assert.equal(
    batches.handOver(() => assert.fail('a refused row never draws'), grow.sourceResident, 16),
    false,
    'it asks no frame',
  )
  assert.equal(batches.seats.get(cube), held)
  assert.ok(live(held))
  assert.deepEqual(batches.handing(), [], 'nor does a wait for the image wait on it')
  batches.reopen()
  assert.equal(batches.seats.get(cube)!.batch.entry.id, 1, 'the opening is on what it wears now')
})

test(`a row never resident is handed over all the same after ${LIVE_MS} ms of frames`, async () => {
  const { batches, cube } = cubeMoved()
  await Promise.resolve()
  const step = 100
  let seated = 0
  const count = () => void seated++,
    never = () => false
  for (let frame = 1; frame < LIVE_MS / step; frame++) batches.handOver(count, never, step)
  assert.equal(seated, 0, 'it waits while frames are counted')
  batches.handOver(count, never, step)
  assert.equal(seated, 1, 'its pages never came: it draws as the session can')
  assert.equal(batches.seats.get(cube)!.batch.entry.id, 1)
})

// A session that tells the pages the camera asks of the row (`sourceAsked`) hands the mesh over on
// them: no page waited on whole — none prefetched — before a readback asks; every page, as before,
// while the camera has left the view that readback was cut under.
test('a mesh is handed over on the pages the camera asks of its new row, every page while the camera moved', async () => {
  const { batches, cube } = cubeMoved()
  await Promise.resolve()
  let pages: SourceAsked = 'waiting',
    whole = 0
  const every = () => (whole++, false)
  const hand = (each: Mesh) => show(batches, each)
  assert.equal(
    batches.handOver(hand, every, 16, () => pages),
    true,
    'not asked yet: it waits',
  )
  assert.equal(whole, 0, 'no page waited on whole, none prefetched')
  pages = 'moved'
  assert.equal(
    batches.handOver(hand, every, 16, () => pages),
    true,
  )
  assert.equal(whole, 1, 'the camera moved since: every page, as before')
  pages = 'asked'
  assert.equal(
    batches.handOver(hand, every, 16, () => pages),
    false,
  )
  assert.equal(batches.seats.get(cube)!.batch.entry.id, 1, 'handed over on the pages asked')
})

test('the next opening hands every moving mesh over to the row it moved to last', async () => {
  const { batches, cube } = cubeMoved()
  const floor = mesh()
  batches.seat(floor, cutOf('floor'), entryOf(0))
  await Promise.resolve()
  const opened = batches.reopen()
  assert.equal(batches.moving, false)
  assert.equal(batches.seats.get(cube)!.batch.entry.id, 1)
  assert.deepEqual(
    opened.map((batch) => batch.key),
    ['box/1/0/0/0', 'floor/0/0/0/0'],
    'the batch it left, worn by none, is dropped',
  )
})

test('a mesh drawn from no row yet is seated at once', () => {
  const { batches, grow } = joining()
  const cube = mesh()
  batches.seat(cube, box, entryOf(0))
  batches.reopen()
  const late = mesh()
  batches.seat(late, cutOf('late'), entryOf(0))
  const seated: Mesh[] = []
  batches.join((each) => seated.push(each), grow)
  assert.deepEqual(seated, [late], 'it has no row to keep drawing')
  assert.equal(batches.moving, false)
})

test('a mesh comes while its batch joins, draws once it joined, and draws whole once its row draws with every page resident, or once its batch is refused', async () => {
  for (const refusal of [undefined, 'the device refused the size of the page pool']) {
    const { batches, grow, drawn, handed } = joining(refusal)
    const late = mesh()
    assert.equal(batches.arrival(late, grow.sourceResident), 'coming', 'seated nowhere')
    batches.seat(late, cutOf('late'), entryOf(0))
    batches.join(() => {}, grow)
    assert.equal(batches.arrival(late, grow.sourceResident), 'coming', 'its batch joining')
    await new Promise((resolve) => setTimeout(resolve))
    const what = refusal ? 'refused, it never draws' : 'its pages not resident yet'
    assert.equal(batches.arrival(late, grow.sourceResident), refusal ? 'whole' : 'drawn', what)
    drawn.add(handed[0].rows!)
    assert.equal(batches.arrival(late, grow.sourceResident), 'whole', 'drawn whole')
  }
})
