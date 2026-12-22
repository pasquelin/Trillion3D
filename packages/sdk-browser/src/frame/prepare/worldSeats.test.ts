// The cells that hold their actor seat it in the session's cut, for the backend's life; a cut made to
// replace it seats every one held, a step at a time; and more slots are owed as its seats say — asked
// again after a device refusal once many more are, not at every image.
import test from 'node:test'
import assert from 'node:assert/strict'
import { followHeldCells, seatHeldCells, seatsDue, seatSteps } from './worldSeats.ts'

type Rt = Parameters<typeof followHeldCells>[0]

/** A cut that notes what its seats are told. */
function cutOf() {
  const told: [string, number][] = [],
    sat = new Set<number>(),
    seats = {
      owed: 0,
      cells: () => [...sat],
      hold: (cell: number) => void (sat.add(cell), told.push(['hold', cell])),
      release: (cell: number) => void (sat.delete(cell), told.push(['release', cell])),
    }
  return { told, seats, cut: { seats } as unknown as NonNullable<Rt['run']['gpuSelection']> }
}

test('each cell that starts or stops holding its actor seats it in the running cut, till the end', () => {
  let tell = (_cell: number, _held: boolean) => {},
    stopped = 0
  const worldRoots = {
    watchCells: (watcher: typeof tell) => ((tell = watcher), () => stopped++),
    cells: () => [4, 7].values(),
  }
  const ends = new AbortController(),
    first = cutOf(),
    grown = cutOf()
  let woken = 0
  const run: { gpuSelection?: unknown; gate: object } = {
    gate: { resourcesChanged: () => woken++ },
  }
  const rt = { context: { worldRoots }, signal: ends.signal, run } as unknown as Rt
  followHeldCells(rt)
  tell(1, true)
  run.gpuSelection = first.cut
  tell(2, true)
  tell(2, false)
  assert.deepEqual(first.told, [
    ['hold', 2],
    ['release', 2],
  ])
  assert.equal(woken, 2, 'the next image reads each')
  seatHeldCells(rt.context, grown.cut)
  run.gpuSelection = grown.cut
  tell(4, false)
  assert.deepEqual(grown.told, [
    ['hold', 4],
    ['hold', 7],
    ['release', 4],
  ])
  assert.equal(first.told.length, 2)
  ends.abort()
  assert.equal(stopped, 1)
})

test('a cut made beside seats the loaded cells one a step, then those that moved since', () => {
  const { told, cut } = cutOf()
  let loaded = [4, 7, 9]
  const context = { worldRoots: { cells: () => loaded.values() } } as unknown as Rt['context']
  const steps = seatSteps(context, cut)
  steps.next()
  assert.deepEqual(told, [['hold', 4]], 'a frame may come between two')
  while (!steps.next().done);
  assert.equal(told.length, 3)
  loaded = [7, 9, 12]
  told.length = 0
  seatHeldCells(context, cut)
  assert.deepEqual(told[0], ['release', 4], 'let go first: its slots serve the next')
  assert.ok(told.some(([what, cell]) => what === 'hold' && cell === 12))
  assert.deepEqual(cut.seats!.cells(), [7, 9, 12])
})

test('a cut of more slots is owed as its seats say; after a refusal, once 64 more are asked', () => {
  const { cut, seats } = cutOf(),
    rt = { run: { gpuSelection: cut }, growth: undefined } as unknown as Parameters<
      typeof seatsDue
    >[0]
  assert.equal(seatsDue(rt), false)
  seats.owed = 200
  assert.equal(seatsDue(rt), true)
  Object.assign(rt, { growth: { refusedSeats: 200 } })
  assert.equal(seatsDue(rt), false)
  seats.owed = 263
  assert.equal(seatsDue(rt), false, 'one actor more asks no whole cut')
  seats.owed = 264
  assert.equal(seatsDue(rt), true)
})
