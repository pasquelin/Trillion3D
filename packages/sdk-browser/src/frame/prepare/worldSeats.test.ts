// The cells that hold their actor seat it in the session's cut, for the backend's life; a cut made to
// replace it seats every one held; and more slots are owed while actors wait for one — asked for
// once per device refusal, not at every image.
import test from 'node:test'
import assert from 'node:assert/strict'
import { followHeldCells, seatHeldCells, seatsDue } from './worldSeats.ts'

type Rt = Parameters<typeof followHeldCells>[0]

/** A cut that notes what its seats are told. */
function cutOf() {
  const told: [string, number][] = [],
    seats = {
      waiting: 0,
      hold: (cell: number) => void told.push(['hold', cell]),
      release: (cell: number) => void told.push(['release', cell]),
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

test('more slots are owed while actors wait; after a refusal, once more of them wait', () => {
  const { cut, seats } = cutOf(),
    rt = { run: { gpuSelection: cut }, growth: undefined } as unknown as Parameters<
      typeof seatsDue
    >[0]
  assert.equal(seatsDue(rt), false)
  seats.waiting = 2
  assert.equal(seatsDue(rt), true)
  Object.assign(rt, { growth: { refusedSeats: 2 } })
  assert.equal(seatsDue(rt), false)
  seats.waiting = 3
  assert.equal(seatsDue(rt), true)
})
