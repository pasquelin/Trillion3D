// A resource the open session was not opened with is never silently left undrawn: its batch is
// handed to the session (`join`), or says by name why not; a session that holds no way to take it
// leaves its meshes waiting, and the next opening sizes it and seats every one of them on a row.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { createWorldBatches } from './batches.ts'
import { createWorldRanks } from './ranks.ts'
import { cutOf, entry, wear } from './batches.fixture.ts'
import { SESSION_CLOSED } from '../../placement/engineSceneUpdates.ts'

const mesh = () => ({}) as Mesh

test('a batch the session cannot be handed waits for the next opening, then is drawn', () => {
  const touched: number[] = []
  const batches = createWorldBatches(
    (_, from, to) => {
      for (let row = from; row <= to; row++) touched.push(row)
    },
    wear,
    createWorldRanks(),
  )
  const first = mesh()
  batches.seat(first, cutOf('a'), entry)
  batches.reopen() // the first session opens on resource `a`
  const late = mesh()
  assert.equal(batches.seat(late, cutOf('b'), entry), false, 'no row in a batch not opened')
  assert.deepEqual(
    batches.growHeld(() => {}),
    [],
    'no session grows a batch it does not hold',
  )
  assert.deepEqual(
    batches.join(() => {}),
    [],
    'a session with no way to take it is handed nothing',
  )
  const opened = batches.reopen()
  assert.deepEqual(opened.map((batch) => batch.cut.key).sort(), ['a', 'b'])
  const seat = batches.seats.get(late)!
  assert.equal(seat.batch.cut.key, 'b')
  assert.ok(seat.row >= 0 && seat.batch.owners[seat.row] === late, 'on a row the session draws')
})

test('a batch no mesh wears any more leaves at the next opening', () => {
  const batches = createWorldBatches(() => {}, wear, createWorldRanks())
  const gone = mesh()
  batches.seat(gone, cutOf('a'), entry)
  batches.seat(mesh(), cutOf('b'), entry)
  batches.reopen()
  batches.unseat(gone)
  assert.deepEqual(
    batches.reopen().map((batch) => batch.cut.key),
    ['b'],
  )
})

test('a batch the session holds that its last wearer leaves is let go, the last of its resource', () => {
  const batches = createWorldBatches(() => {}, wear, createWorldRanks())
  // A mesh gone from the world, and a merged cell's mesh its cell undid: no hand-over either.
  const [gone, owner, kept] = [mesh(), mesh(), mesh()]
  batches.seat(gone, cutOf('a'), entry)
  batches.seat(owner, cutOf('merged'), entry)
  batches.seat(kept, cutOf('b'), entry)
  batches.reopen() // the session holds the three batches
  batches.unseat(gone)
  batches.unseat(owner)
  const released: [string, boolean][] = []
  batches.takeEmptied((batch, last) => released.push([batch.cut.key, last]))
  assert.deepEqual(released, [
    ['a', true],
    ['merged', true],
  ])
  assert.equal(batches.emptied, false, 'none left to let go')
})

test('a batch keeps the order it was given at its first seat, whichever batches leave', () => {
  const batches = createWorldBatches(() => {}, wear, createWorldRanks())
  const [a, b, c] = [mesh(), mesh(), mesh()]
  batches.seat(a, cutOf('a'), entry)
  batches.seat(b, cutOf('b'), entry)
  const first = batches.reopen()
  assert.deepEqual(
    first.map((batch) => batch.order),
    [0, 1],
  )
  batches.unseat(a)
  batches.seat(c, cutOf('c'), entry)
  assert.deepEqual(
    batches.reopen().map((batch) => [batch.cut.key, batch.order]),
    [
      ['b', 1],
      ['c', 2],
    ],
  )
})

test('a batch the session was not opened with is handed to it, seated, and waits for nothing', async () => {
  const handed: unknown[] = []
  const grow = {
    growsInPlace: () => true,
    growPlacements() {},
    addPlacements: (batch: unknown, primitive: unknown) => (
      handed.push([batch, primitive]),
      Promise.resolve(undefined)
    ),
  }
  const batches = createWorldBatches(() => {}, wear, createWorldRanks())
  batches.seat(mesh(), cutOf('a'), entry)
  batches.reopen()
  const late = mesh()
  batches.seat(late, cutOf('b'), entry)
  const seated: Mesh[] = []
  const joined = batches.join((each) => seated.push(each), grow)
  assert.deepEqual(
    joined.map((batch) => batch.cut.key),
    ['b'],
  )
  assert.deepEqual(seated, [late], 'its mesh holds a row')
  assert.deepEqual(
    handed,
    [[joined[0], { key: 'b', mesh: 0 }]],
    'the session heard it once, at its rank',
  )
  await Promise.resolve()
})

/** Two batches seated, the session opened between them, so the second joins it late through
 *  `addPlacements` (`stopped` saying whether the session stopped, where given) and the frame's
 *  task passes: each refusal said in `said`. */
async function joinedLate(
  addPlacements: () => Promise<string | undefined>,
  stopped?: () => boolean,
) {
  const said: string[][] = []
  const grow = {
    growsInPlace: () => true,
    growPlacements() {},
    addPlacements,
    ...(stopped && { stopped }),
  }
  const batches = createWorldBatches(
    () => {},
    wear,
    createWorldRanks(),
    (what, reason) => said.push([what, reason]),
  )
  batches.seat(mesh(), cutOf('a'), entry)
  batches.reopen()
  batches.seat(mesh(), cutOf('b'), entry)
  batches.join(() => {}, grow)
  await new Promise((resolve) => setTimeout(resolve))
  return { said, batches, grow }
}

test('a batch the session refuses is said by name, once, and no opening is asked', async () => {
  const { said, batches, grow } = await joinedLate(() => Promise.resolve('an address of two pages'))
  assert.deepEqual(said, [['the batch of b/0/0/0/0', 'an address of two pages']])
  batches.join(() => {}, grow)
  assert.equal(said.length, 1, 'said once')
})

/** How a join ends: what the session answers or throws, and whether it stopped meanwhile. */
const ENDS: [string, () => Promise<string | undefined>, boolean, boolean][] = [
  ['answered closed', () => Promise.resolve(SESSION_CLOSED), false, false],
  ['thrown by a lost device', () => Promise.reject(new Error('WEBGPU_LOST')), true, false],
  [
    'aborted by a close',
    () => Promise.reject(new DOMException('aborted', 'AbortError')),
    true,
    false,
  ],
  [
    'aborted, the session live',
    () => Promise.reject(new DOMException('', 'AbortError')),
    false,
    true,
  ],
]

test('a batch whose join a closing session ended is said by no one, the next opening taking it; a throw under a live session is a refusal', async () => {
  for (const [what, ends, stopped, refused] of ENDS) {
    const { said } = await joinedLate(ends, () => stopped)
    assert.equal(said.length, refused ? 1 : 0, what)
  }
})

test('rows a session does not grow are said by name, once, and their meshes wait', () => {
  const said: string[][] = []
  const batches = createWorldBatches(
    () => {},
    wear,
    createWorldRanks(),
    (what, reason) => said.push([what, reason]),
  )
  // One resource, as the table hands every mesh of a content.
  const a = cutOf('a')
  const first = mesh()
  batches.seat(first, a, entry)
  batches.reopen()
  const second = mesh()
  batches.seat(second, a, entry)
  const refusing = { growsInPlace: () => false, growPlacements() {} }
  assert.deepEqual(
    batches.growHeld(() => {}, refusing),
    [],
  )
  assert.deepEqual(
    batches.growHeld(() => {}, refusing),
    [],
  )
  assert.equal(said.length, 1)
  assert.equal(said[0][1], 'its rows cannot grow in place')
  assert.equal(batches.seats.get(second)!.row, -1, 'it waits')
})

test('a mesh seated and unseated between two seat passes leaves no batch to hand the session', () => {
  const handed: unknown[] = []
  const grow = {
    growsInPlace: () => true,
    growPlacements() {},
    addPlacements: (batch: unknown) => (handed.push(batch), Promise.resolve(undefined)),
  }
  const batches = createWorldBatches(() => {}, wear, createWorldRanks())
  batches.seat(mesh(), cutOf('a'), entry)
  batches.reopen()
  // A merged cell's mesh seated as its build lands, its cell undone before the next frame.
  const owner = mesh()
  batches.seat(owner, cutOf('merged'), entry)
  batches.unseat(owner)
  assert.deepEqual(
    batches.join(() => {}, grow),
    [],
  )
  assert.deepEqual(handed, [], 'no resource let go is handed')
})

test('a content cut anew under the key of a batch no session held draws its new resource', () => {
  const batches = createWorldBatches(() => {}, wear, createWorldRanks())
  const placed = mesh()
  batches.seat(placed, cutOf('a'), entry)
  batches.unseat(placed) // its resource let go with it
  const again = cutOf('a')
  batches.seat(placed, again, entry)
  assert.equal(batches.seats.get(placed)!.batch.cut, again)
})

test('a resource cut anew under the key of a batch a session still holds takes a batch of its own', () => {
  const batches = createWorldBatches(() => {}, wear, createWorldRanks())
  const held = mesh()
  batches.seat(held, cutOf('a'), entry)
  batches.reopen() // the session holds the first resource's batch
  const again = cutOf('a')
  const late = mesh()
  batches.seat(late, again, entry)
  const seat = batches.seats.get(late)!
  assert.equal(seat.batch.cut, again, 'never the held batch of the first')
  assert.notEqual(seat.batch, batches.seats.get(held)!.batch)
})
