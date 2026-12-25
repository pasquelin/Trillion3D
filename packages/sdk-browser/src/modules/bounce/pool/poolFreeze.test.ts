// The pool refines, then holds (`poolWgsl.ts`, `judgeMoves`), on its kernels run as JavaScript (`pool.fixture.ts`): after a change of
// the lights, a move of the view or of what the traces read, every probe is traced twice — the second round makes again from its
// neighbours' new maps a map the filter made from their old ones —, then nothing is traced till the next; a probe's first trace makes
// the six probes beside it, whose filter reads its map, traced once more. No statistic decides it: a light that moves one way here and
// the other there is traced as one that moves all one way, and a still world's noise never reopens it (#1598).
import test from 'node:test'
import assert from 'node:assert/strict'
import { poolAt, type PoolImage } from './pool.fixture.ts'

/** A pool round the eye whose cells `0` to `5` cells off it along x are read, and its images: each marks them, runs the pass at `rank`
 *  and answers the probes it queued. */
function sixCells(eye = [5, 5, 5]) {
  const { pool, around } = poolAt(eye)
  const along = [0, 1, 2, 3, 4, 5]
  const image = (rank: number, more: Partial<PoolImage> = {}) => {
    for (const d of along) pool.mark(0, ...around(0, d, 0, 0))
    return pool.image({ rank, eye, budget: 64, ...more })
  }
  return { pool, along, image }
}

// Mutants: the second round never begun (`W_SECOND` left out of `refines`), red on the second image; a probe traced at the pass of a
// move still owing (`<=` for `<` in `owes`), red on the third; the round owed left out of the tally, red on the series at the first.
test('a first fill traces every probe twice, then nothing, image after image', () => {
  const { pool, image } = sixCells()
  assert.equal(image(2).length, 6, 'the first traces')
  assert.equal(pool.tally().refreshing, 6, 'a second round is owed: the series stays open')
  assert.equal(image(3).length, 6, 'the second round')
  assert.equal(pool.tally().refreshing, 0)
  for (let rank = 4; rank < 12; rank++) assert.equal(image(rank).length, 0, `still at ${rank}`)
})

// Mutant: inputs that moved not read by the judge (`pool.inputsMoved`), red: a change no restart says holds the probes.
test('inputs that moved, a view that moved or a change of the lights traces every probe twice, then holds', () => {
  const moves: [string, Partial<PoolImage>][] = [
    ['inputs', { inputs: true }],
    ['view', { eye: [5.5, 5, 5] }],
    ['lights', { restart: true }],
  ]
  for (const [name, move] of moves) {
    const { image } = sixCells()
    image(2)
    image(3)
    assert.equal(image(4).length, 0, `${name}: held before`)
    const eye = move.eye
    assert.equal(image(5, move).length, 6, `${name}: the first round`)
    assert.equal(image(6, eye ? { eye } : {}).length, 6, `${name}: the second`)
    assert.equal(image(7, eye ? { eye } : {}).length, 0, `${name}: held`)
  }
  // While the inputs move, every image traces every probe; once they stand, one round more.
  const { image } = sixCells()
  image(2)
  image(3)
  for (let rank = 4; rank < 8; rank++) assert.equal(image(rank, { inputs: true }).length, 6)
  assert.equal(image(8).length, 6, 'the second round once they stand')
  assert.equal(image(9).length, 0)
})

// Mutant: one last view kept for all (`probeViewMoved` keyed on no view), red: the series of two still views never closes.
test('two still views drawn in turn trace every probe twice, then nothing', () => {
  const { image } = sixCells()
  const placed = { view: {}, eye: [5.5, 5, 5] }
  const drawn = (rank: number) => image(rank, rank % 2 ? placed : {}).length
  assert.deepEqual(
    [2, 3, 4].map(drawn),
    [6, 6, 6],
    'the first image of each view, then the second round',
  )
  for (let rank = 5; rank < 12; rank++) assert.equal(drawn(rank), 0, `still at ${rank}`)
})

// Mutants: a first trace staling no neighbour (`staleNeighbours` left out), red on the neighbour; staling every probe, red on the far ones.
test('a probe first traced in a still pool has the probes beside it traced again once, and those alone', () => {
  const { pool, along, image } = sixCells()
  image(2)
  image(3)
  assert.equal(image(4).length, 0)
  // A cell read anew beside the last one (`5` cells off the eye, so `6`): its probe traced, then its one neighbour among the probes.
  along.push(6)
  const fresh = image(5)
  assert.deepEqual(
    fresh.map((probe) => probe.fresh),
    [true],
  )
  const again = image(6)
  assert.equal(again.length, 1, 'its neighbour, whose filter reads its map')
  assert.equal(again[0]!.cell[0], fresh[0]!.cell[0] - 1)
  assert.equal(pool.tally().refreshing, 0)
  assert.equal(image(7).length, 0)
})

// Mutant: the judge's sum read again (any statistic of the traces reopening the round), red: the pool holds with nothing said.
test('a world that stands holds its probes, however long it is drawn', () => {
  const { image } = sixCells()
  image(2)
  image(3)
  let traced = 0
  for (let rank = 4; rank < 200; rank++) traced += image(rank).length
  assert.equal(traced, 0)
})

// The budget short of the pool: the first round goes on across images till every probe is traced since the move, then the second.
test('a round the budget cannot trace at once goes on over images, the second after the first', () => {
  const { pool, image } = sixCells()
  const counts: number[] = []
  for (let rank = 2; rank < 12; rank++) counts.push(image(rank, { budget: 4 }).length)
  // The first traces are never held to the budget (the first bucket): six; then the second round, four then two; then none.
  assert.deepEqual(counts, [6, 4, 2, 0, 0, 0, 0, 0, 0, 0])
  assert.equal(pool.tally().refreshing, 0)
})

// Mutant: a probe read at rest given back after the kept frames (`readAtRest` left out of `updateProbes`), red: the cell the jitter reads
// once in ten images is a new probe each time, its first trace and its neighbour's again, and a still view never holds.
test('a still view keeps the probe of a cell its jitter reads now and then, and traces it no more', () => {
  const { pool, along, image } = sixCells()
  // A budget the free slots hold many times over: a pool with room enough (a pool short of room for the frame's budget of new probes
  // gives back what nothing reads after two frames, at rest too — `updateProbes`).
  const budget = 8
  image(2, { budget })
  image(3, { budget })
  // The seventh cell, read once in ten images — past the eight frames a probe nothing reads is kept.
  const traced: number[] = []
  for (let rank = 4; rank < 64; rank++) {
    if (rank % 10 === 4) along.push(6)
    traced.push(image(rank, { budget }).length)
    if (along.length > 6) along.pop()
  }
  // Its first trace and its neighbour's, then nothing, however often the jitter leaves it and comes back.
  assert.deepEqual(traced.slice(0, 2), [1, 1])
  assert.equal(
    traced.slice(2).reduce((sum, n) => sum + n, 0),
    0,
  )
  assert.equal(pool.tally().live, 7)
})
