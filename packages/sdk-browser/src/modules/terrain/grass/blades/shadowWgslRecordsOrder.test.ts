// The blades' shadows' records whatever order the threads run in (`shadowWgsl.ts`,
// `BLADE_SHADOW_RECORD_*`): the moving pages' half holds the same pages, lists them the same and
// gives the maps drawn uncached their turns, image after image.
import test from 'node:test'
import assert from 'node:assert/strict'
import { bladeShadowDemandOf, bladeShadowDemandWord } from './shadow.ts'
import {
  BLADE_SHADOW_CELLS,
  BLADE_SHADOW_DEMAND_SHIFT,
  BLADE_SHADOW_RECORD_MOVING,
  BLADE_SHADOW_RECORD_SPILLED,
  BLADE_SHADOW_ROOM,
  BLADE_SHADOW_WORD,
} from './shadowWgsl.ts'
import { type V2 } from './shadowWgsl.fixture.ts'
import { COUNTING, LISTING, recordsRun } from './shadowWgslRecords.fixture.ts'

/** Three pages of a room of 64 items and 2000 cells cleared, page 0 counted asking `first`, then
 *  page 1 asking `second`, page 2 asking `third` counted once page 1 took `steps` atomic steps
 *  (`between`) or after it: which pages spilled, and the moving pages' demand. Only past one step
 *  is page 2 left to count once page 1 is done (`settle`): at one step it must have run between,
 *  or never. */
function countedThree(first: V2, second: V2, third: V2, order: 'between' | 'after', steps = 1) {
  const { run, scope, interleave, settle } = recordsRun(3, 64, 2000)
  for (const at of [0, 1, 2]) run.bladeShadowMarkCleared(at)
  run.bladeShadowCount(0, first)
  const last = () => run.bladeShadowCount(2, third)
  if (order === 'between') interleave(last, steps)
  run.bladeShadowCount(1, second)
  if (steps > 1) settle()
  if (order === 'after') last()
  return {
    spilled: scope.records.map((r) => (r & BLADE_SHADOW_RECORD_SPILLED) !== 0),
    demand: bladeShadowDemandOf(scope.counters[BLADE_SHADOW_WORD.demand]!),
  }
}

test("a cost the half refuses is never seen by another thread: the moving pages' half holds the same pages whatever order the threads count in", () => {
  // A room of 2000 cells, its half 1000. Page 0 counted first, 600 cells; page 1 asks 600 more,
  // past the half; page 2 asks 300, which the half holds beside page 0's.
  // Page 2 counted while page 1 is half way through its own count, or after it.
  const counted = (order: 'between' | 'after') => countedThree([600, 2], [600, 2], [300, 1], order)
  const after = counted('after')
  assert.deepEqual(after, { spilled: [false, true, false], demand: [900, 3] })
  assert.deepEqual(counted('between'), after, 'page 2 held whatever the order')
})

test("a cost the items refuse once its cells would hold never moves the cells: the moving pages' half holds the same pages whatever order the threads count in", () => {
  // A room of 2000 cells and 64 items, its half 1000 and 32. Page 0 counted first, 100 cells and
  // 30 items; page 1 asks 500 cells, which the half holds, and 5 items, which it does not; page 2
  // asks 450 cells and 1 item, which the half holds beside page 0's.
  // Page 2 counted once page 1 took two atomic steps — where its cells would be claimed alone —,
  // or after it.
  const counted = (order: 'between' | 'after') =>
    countedThree([100, 30], [500, 5], [450, 1], order, 2)
  const after = counted('after')
  assert.deepEqual(after, { spilled: [false, true, false], demand: [550, 31] })
  assert.deepEqual(counted('between'), after, 'page 2 held whatever the order')
})

test('a demand word holds the half of the room in its two fields, no carry between them', () => {
  const half: V2 = [BLADE_SHADOW_CELLS / 2, BLADE_SHADOW_ROOM / 2]
  assert.ok(half[0] < 2 ** BLADE_SHADOW_DEMAND_SHIFT, 'the cells below the items')
  assert.ok(half[1] < 2 ** (32 - BLADE_SHADOW_DEMAND_SHIFT), 'the items within the word')
  assert.deepEqual(bladeShadowDemandOf(bladeShadowDemandWord(half[0], half[1])), half)
})

test('the cached pages already moving take the half before the maps drawn uncached: none of them spills, whatever order the threads count in', () => {
  // A room of 2000 cells, its half 1000. Page 0 a cached page recorded moving, 500 cells; pages 1
  // and 2 of a sun drawn uncached, 600 cells each: one of them past the half beside page 0.
  const pages: { cost: V2; uncached: boolean }[] = [
    { cost: [500, 1], uncached: false },
    { cost: [600, 2], uncached: true },
    { cost: [600, 2], uncached: true },
  ]
  const counted = (order: number[]) => {
    const { run, scope } = recordsRun(3, 64, 2000)
    scope.records[0] = BLADE_SHADOW_RECORD_MOVING
    for (const at of order) run.bladeShadowMarkCleared(at)
    for (const phase of COUNTING)
      for (const at of order)
        if (run.bladeShadowCounted(at, pages[at]!.uncached, phase))
          run.bladeShadowCount(at, pages[at]!.cost)
    return scope.records.map((r) => (r & BLADE_SHADOW_RECORD_SPILLED) !== 0)
  }
  const cachedFirst = counted([0, 1, 2])
  assert.deepEqual(cachedFirst, [false, true, true])
  assert.deepEqual(counted([1, 2, 0]), cachedFirst, 'the cached page held whatever the order')
})

test('a page the half could not hold lists after those it held, in what they leave of the room: the same pages listed whatever order the threads list in', () => {
  // A room of 2000 cells, its half 1000. Pages 0 and 1 of a sun drawn uncached, 600 cells each:
  // page 0 held in the half, page 1 past it. The still pages listed 500 cells before them.
  const listed = (order: number[]) => {
    const { run, scope } = recordsRun(2, 64, 2000)
    for (const at of [0, 1]) {
      run.bladeShadowMarkCleared(at)
      run.bladeShadowCount(at, [600, 2])
    }
    let cells = 500
    const drawn = [false, false]
    for (const phase of LISTING)
      for (const at of order) {
        if (!run.bladeShadowListing(at, phase)) continue
        run.bladeShadowLetGo(at)
        if (cells + 600 <= scope.shade.cells) {
          cells += 600
          drawn[at] = true
        }
      }
    return { drawn, cells, records: scope.records }
  }
  const held = listed([0, 1])
  assert.deepEqual(held, { drawn: [true, true], cells: 1700, records: [0, 0] })
  assert.deepEqual(listed([1, 0]), held, 'page 1 listed whatever the order')
})

test('the maps drawn uncached the half cannot hold together take turns from image to image: none is left out at every image, whatever order the threads count in', () => {
  // A room of 2000 cells, its half 1000; pages 0 and 1 of a sun drawn uncached, 600 cells each, at
  // every image: the half holds one of them.
  for (const order of [
    [0, 1],
    [1, 0],
  ]) {
    const { run, scope } = recordsRun(2, 64, 2000)
    const held = [0, 0]
    for (let turn = 0; turn < 4; turn++) {
      scope.counters.fill(0)
      scope.shade.turn = turn
      for (const at of order) run.bladeShadowMarkCleared(at)
      for (const phase of COUNTING)
        for (const at of order)
          if (run.bladeShadowCounted(at, true, phase)) run.bladeShadowCount(at, [600, 2])
      for (const at of order) {
        if ((run.bladeShadowLetGo(at) & BLADE_SHADOW_RECORD_SPILLED) === 0) held[at]!++
      }
    }
    assert.deepEqual(held, [2, 2], `each page held at every other image, the threads in ${order}`)
  }
})
