// What a probe at rest is kept by, and what wakes it (#1773), on the pool's kernels run as JavaScript (`pool.fixture.ts`): the room the pool
// has, the view turned about its eye, a first trace beside an adaptive probe — and none of it follows the order the card runs its threads in.
import test from 'node:test'
import assert from 'node:assert/strict'
import { POOL_SLOT } from '../../../lighting/bounce/pool/poolLayout.ts'
import { poolAt, type PoolImage } from './pool.fixture.ts'
import { miss } from './poolCells.fixture.ts'

const EYE = [5, 5, 5]

/** An adaptive pool of `capacity` probes whose cell `0` beside the eye holds an adaptive probe, both at rest; `image` marks the cells `along`
 *  x and runs the pass. */
function withAdaptive(capacity: number, budget: number, reversed = false) {
  const { pool, around, entryOf, cascades } = poolAt(EYE, capacity, true, reversed)
  const cell = around(0, 0, 0, 0)
  const image = (rank: number, along: number[] = [0], more: Partial<PoolImage> = {}) => {
    for (const d of along) pool.mark(0, ...around(0, d, 0, 0))
    return pool.image({ rank, eye: EYE, budget, keep: 2, ...more })
  }
  image(1)
  miss(pool.misses, cascades.levels.length * cascades.cells, entryOf(0, cell), 9, [64, 64, 64])
  image(2)
  assert.equal(pool.tally().live, 2)
  for (let rank = 3; rank < 6; rank++) image(rank)
  /** The ranks of the probes queued, by the slot's own word: zero for a cell's own. */
  const ranks = (queued: { slot: number }[]) =>
    queued.map(({ slot }) => pool.slots[slot * POOL_SLOT.words + POOL_SLOT.rank]).sort()
  return { pool, image, ranks }
}

// Mutant: `spare` left out of `readAtRest`, red: the adaptive probe holds its slot for ever and the pool stays short.
test('an adaptive probe nothing reads is kept at rest with room enough, given back where the pool is short of it', () => {
  const roomy = withAdaptive(64, 1),
    short = withAdaptive(8, 8)
  for (let rank = 6; rank < 20; rank++) {
    roomy.image(rank)
    short.image(rank)
  }
  assert.equal(roomy.pool.tally().live, 2, 'room enough: kept')
  assert.equal(short.pool.tally().live, 1, 'six free slots for eight new probes: given back')
})

// Mutants: the bit of a marked cell read for its own probe alone (rank 0), red: the adaptive probe keeps a light filtered without the new
// map; an adaptive probe's first trace marking its neighbours (`SLOT_RANK` unread in `emitProbes`), red on the last.
test('a first trace beside a cell wakes every probe of it, its adaptive ones too; an adaptive one wakes none', () => {
  const { pool, image, ranks } = withAdaptive(64, 8)
  assert.equal(image(6).length, 0, 'at rest')
  assert.deepEqual(ranks(image(7, [0, 1])), [0], 'the cell beside, read anew')
  assert.deepEqual(ranks(image(8, [0, 1])), [0, 1], 'the cell’s own probe and its adaptive one')
  assert.equal(pool.tally().refreshing, 0)
  assert.equal(image(9, [0, 1]).length, 0)
  const lone = poolAt(EYE, 64, true)
  const run = (rank: number) => {
    for (const d of [0, 1]) lone.pool.mark(0, ...lone.around(0, d, 0, 0))
    return lone.pool.image({ rank, eye: EYE, budget: 8 })
  }
  for (let rank = 1; rank < 5; rank++) run(rank)
  const entries = lone.cascades.levels.length * lone.cascades.cells
  miss(lone.pool.misses, entries, lone.entryOf(0, lone.around(0, 0, 0, 0)), 9, [64, 64, 64])
  assert.equal(run(5).length, 1, 'the adaptive probe’s first trace')
  assert.equal(run(6).length, 0, 'read by no filter but its own')
})

// Mutants: a turn told as a move (`inputsMoved`), red: every probe is traced again; a turn told nothing (`turned` left out of `readAtRest`),
// red: the probes behind the view stay for good.
test('a view that turns on the spot traces only the cells it reads anew, and lets go of those behind it', () => {
  const { pool, around } = poolAt(EYE)
  const drawn = (rank: number, along: number[], heading: number) => {
    for (const d of along) pool.mark(0, ...around(0, d, 0, 0))
    return pool.image({ rank, eye: EYE, budget: 8, heading }).length
  }
  const ahead = [3, 4, 5],
    behind = [-5, -4, -3]
  drawn(1, ahead, 0)
  drawn(2, ahead, 0)
  assert.equal(drawn(3, ahead, 0), 0, 'at rest')
  assert.equal(drawn(4, behind, Math.PI), 3, 'the cells it turned to, and nothing else')
  for (let rank = 5; rank < 20; rank++) assert.equal(drawn(rank, behind, Math.PI), 0)
  assert.equal(pool.tally().live, 3, 'those behind it given back')
})

// Mutant: a neighbour made stale by the thread that traces beside it (`staled` read, and written, in `emitProbes`), red: a thread that ran
// before it was traced at its old word.
// The budget holds every probe here: short of it, the probes of the last bucket are taken in the threads' turn (`emitProbes`).
test('the card may run the threads in any order: the same probes are traced and the same counts are read', () => {
  const run = (reversed: boolean) => {
    const { pool, image } = withAdaptive(64, 8, reversed)
    const seen: unknown[] = []
    for (let rank = 6; rank < 15; rank++) {
      const along = rank === 7 || rank === 11 ? [0, 1, 2, 3] : [0, 1]
      const more = rank === 9 ? { restart: true } : rank === 12 ? { heading: 1 } : {}
      const queued = image(rank, along, more)
      const { live, unfilled, refreshing, free } = pool.tally()
      seen.push({ rank, traced: queued.length, live, unfilled, refreshing, free })
    }
    return seen
  }
  assert.deepEqual(run(true), run(false))
})
