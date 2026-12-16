// The blades' shadows' records of the pool's pages (`shadowWgsl.ts`, `BLADE_SHADOW_RECORD_*`) run on
// the processor phase after phase, as the pages' pass runs them over the pages an image clears: the
// moving pages never ask past their half of the room, so the room never refuses one; a page the
// room cannot move keeps its blades still in its static layer; every page's blades lie in one layer
// at every image, never none, never both.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslModule } from '../../../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { bladeShadowAdmitted, bladeShadowDemandOf, bladeShadowDemandWord } from './shadow.ts'
import {
  BLADE_SHADOW_CELLS,
  BLADE_SHADOW_COUNTERS,
  BLADE_SHADOW_DEMAND_SHIFT,
  BLADE_SHADOW_PHASE_COUNT,
  BLADE_SHADOW_PHASE_MOVING,
  BLADE_SHADOW_PHASE_SPILLED,
  BLADE_SHADOW_PHASE_UNCACHED_FIRST,
  BLADE_SHADOW_PHASE_UNCACHED_LAST,
  BLADE_SHADOW_RECORD_CLEARED,
  BLADE_SHADOW_RECORD_DEMOTED,
  BLADE_SHADOW_RECORD_MOVING,
  BLADE_SHADOW_RECORD_PENDING,
  BLADE_SHADOW_RECORD_SPILLED,
  BLADE_SHADOW_ROOM,
  BLADE_SHADOW_WORD,
  bladeShadowRecordsWgsl,
} from './shadowWgsl.ts'
import { type V2 } from './shadowWgsl.fixture.ts'

/** The phases the moving pages' cost is counted in, and those they are listed in, in their order. */
const COUNTING = [
  BLADE_SHADOW_PHASE_COUNT,
  BLADE_SHADOW_PHASE_UNCACHED_FIRST,
  BLADE_SHADOW_PHASE_UNCACHED_LAST,
]
const LISTING = [BLADE_SHADOW_PHASE_MOVING, BLADE_SHADOW_PHASE_SPILLED]

type Ref = { get(): number; set(v: number): void }

/** The records' functions over a scope of their own: `pages` records, the counters, a room of
 *  `room` items and `cells` cells. */
function recordsRun(pages: number, room: number, cells: number) {
  // What runs after a thread's `steps`-th atomic step, before its next (`midway`): another
  // thread's work.
  let midway: (() => void) | undefined,
    steps = 0
  const step = <T>(value: T) => {
    if (--steps > 0) return value
    const between = midway
    midway = undefined
    between?.()
    return value
  }
  const scope = {
    shade: { room, cells, turn: 0 },
    counters: new Array<number>(BLADE_SHADOW_COUNTERS).fill(0),
    records: new Array<number>(pages).fill(0),
    atomicSub: (p: Ref, value: number) => {
      const old = p.get()
      p.set(old - value)
      return step(old)
    },
    atomicAdd: (p: Ref, value: number) => {
      const old = p.get()
      p.set(old + value)
      return step(old)
    },
    atomicLoad: (p: Ref) => step(p.get()),
    atomicCompareExchangeWeak: (p: Ref, compare: number, value: number) => {
      const old = p.get()
      if (old === compare) p.set(value)
      return step({ old_value: old, exchanged: old === compare })
    },
  }
  /** `work` run by another thread between the next thread's `after`-th atomic step and its next. */
  const interleave = (work: () => void, after = 1) => {
    midway = work
    steps = after
  }
  /** The work `interleave` left waiting, run where the thread took fewer steps. */
  const settle = () => {
    steps = 0
    step(undefined)
  }
  const run = shaderRun<{
    bladeShadowMarkCleared(at: number): void
    bladeShadowCounted(at: number, uncached: boolean, phase: number): boolean
    bladeShadowCount(at: number, cost: V2): void
    bladeShadowListing(at: number, phase: number): boolean
    bladeShadowDecide(at: number, wanted: boolean): void
    bladeShadowAsks(at: number): boolean
    bladeShadowSettle(at: number, cost: V2): void
    bladeShadowStill(at: number): boolean
    bladeShadowDemoted(at: number): boolean
    bladeShadowPromoted(at: number, cost: V2): boolean
    bladeShadowStillRoom(): number[]
    bladeShadowLetGo(at: number): number
    bladeShadowForget(at: number): void
    bladeShadowAdmitted(record: number, cost: V2): boolean
  }>(
    wgslModule(bladeShadowRecordsWgsl),
    [
      'bladeShadowMarkCleared',
      'bladeShadowCounted',
      'bladeShadowCount',
      'bladeShadowListing',
      'bladeShadowDecide',
      'bladeShadowAsks',
      'bladeShadowSettle',
      'bladeShadowStill',
      'bladeShadowDemoted',
      'bladeShadowPromoted',
      'bladeShadowStillRoom',
      'bladeShadowLetGo',
      'bladeShadowForget',
      'bladeShadowAdmitted',
    ],
    scope,
  )
  return { run, scope, interleave, settle }
}

/** A page of the pool: what its listing costs (cells, items), whether its level moves there, and
 *  which of its layers hold its blades. */
type Page = { cost: V2; wanted: boolean; inStatic: boolean; inDynamic: boolean }

/**
 * One image over `pages`: the static layers of `statics` and the dynamic layers of `dynamics`
 * cleared, the phases run in order — the near pages admitted first: none here —, each layer
 * listed against the room as the pass lists it (the still pages in what the moving ones do not
 * ask, the moving ones in the whole). Answers the moving pages' cells listed, whether the room
 * refused any listing, and the pages kept still that ask their static layer drawn again at the
 * next image, to move.
 */
function image(
  { run, scope }: ReturnType<typeof recordsRun>,
  pages: Page[],
  statics: number[],
  dynamics: number[],
) {
  scope.counters.fill(0)
  let listed = 0,
    refused = false
  const list = (cost: V2, limit: number) => {
    if (listed + cost[0] > limit) refused = true
    else listed += cost[0]
  }
  for (const at of statics) pages[at]!.inStatic = false
  for (const at of dynamics) pages[at]!.inDynamic = false
  // The first phase: the dynamic layers marked, the static layers decided; then the moving pages'
  // cost counted.
  for (const at of dynamics) run.bladeShadowMarkCleared(at)
  for (const at of statics) run.bladeShadowDecide(at, pages[at]!.wanted)
  for (const at of dynamics)
    if (run.bladeShadowCounted(at, false, BLADE_SHADOW_PHASE_COUNT))
      run.bladeShadowCount(at, pages[at]!.cost)
  // The admission, then the still pages listed in the room the moving ones do not ask.
  for (const at of statics) if (run.bladeShadowAsks(at)) run.bladeShadowSettle(at, pages[at]!.cost)
  const left = scope.shade.cells - bladeShadowDemandOf(scope.counters[BLADE_SHADOW_WORD.demand]!)[0]
  for (const at of statics)
    if (run.bladeShadowStill(at)) {
      list(pages[at]!.cost, left)
      pages[at]!.inStatic = true
    }
  const again = dynamics.filter(
    (at) =>
      pages[at]!.wanted &&
      run.bladeShadowDemoted(at) &&
      run.bladeShadowPromoted(at, pages[at]!.cost),
  )
  // The moving pages listed last, against the whole room: those their half held, then the others.
  const still = listed
  for (const phase of LISTING)
    for (const at of dynamics) {
      if (!run.bladeShadowListing(at, phase)) continue
      if (run.bladeShadowLetGo(at) & BLADE_SHADOW_RECORD_MOVING) {
        list(pages[at]!.cost, scope.shade.cells)
        pages[at]!.inDynamic = true
      }
    }
  return { moving: listed - still, refused, again }
}

test('a page the room cannot move keeps its blades still: every page in one layer at every image, the moving ones in their half', () => {
  // Sixteen pages of a hundred cells each, a room of two thousand: the moving ones' half holds ten.
  const kit = recordsRun(16, 64, 2000)
  const all = Array.from({ length: 16 }, (_, k) => k)
  const pages: Page[] = all.map(() => ({
    cost: [100, 1],
    wanted: true,
    inStatic: false,
    inDynamic: false,
  }))
  let again: number[] = []
  const once = (statics: number[], dynamics: number[], what: string) => {
    const drawn = image(kit, pages, [...new Set([...statics, ...again])], dynamics)
    const { moving, refused } = drawn
    again = drawn.again
    assert.equal(refused, false, `${what}: the room refused no page`)
    assert.ok(moving <= 1000, `${what}: the moving pages listed ${moving} cells, their half 1000`)
    for (const [at, page] of pages.entries())
      assert.equal(
        Number(page.inStatic) + Number(page.inDynamic),
        1,
        `${what}: page ${at}'s blades in one layer (static ${page.inStatic}, dynamic ${page.inDynamic})`,
      )
    return moving
  }
  // The pages come, both layers cleared: ten move, six are kept still, none lost.
  assert.equal(once(all, all, 'the first image'), 1000)
  assert.equal(kit.scope.counters[BLADE_SHADOW_WORD.demoted], 6)
  // The push goes on: the dynamic layers cleared at each image, the same ten move.
  for (let k = 0; k < 3; k++) assert.equal(once([], all, `image ${k + 2}`), 1000)
  // The box steps: half the static layers drawn again, those already moving kept so — counted
  // with the pages they move with —, the others admitted only where the half holds them.
  once(
    all.filter((at) => at % 2 === 0),
    all,
    'a step',
  )
  // Four pages turn still: their static layers drawn again with their blades; the room they leave
  // taken at the next image by four of the pages it kept still, theirs drawn again to move.
  for (const at of [0, 1, 2, 3]) pages[at]!.wanted = false
  once([0, 1, 2, 3], all, 'four pages still')
  assert.equal(again.length, 4, 'four kept still ask to move again')
  assert.equal(once([], all, 'four more move'), 1000)
  assert.deepEqual(again, [], 'none more: the half is full')
  assert.equal(
    pages.filter((page) => page.inDynamic).length,
    10,
    'ten move, the four still and two kept still the rest',
  )
  // The field stands again: every static layer drawn again, every page still.
  for (const page of pages) page.wanted = false
  assert.equal(once(all, all, 'upright'), 0)
  assert.ok(kit.scope.records.every((r) => (r & BLADE_SHADOW_RECORD_MOVING) === 0))
  // A static layer drawn again whose dynamic one the image does not clear keeps what it recorded.
  pages[5]!.wanted = true
  once(all, all, 'one wants again')
  const before = kit.scope.records[5]!
  once([5], [], 'its static alone')
  assert.equal(
    kit.scope.records[5]! & BLADE_SHADOW_RECORD_MOVING,
    before & BLADE_SHADOW_RECORD_MOVING,
  )
  assert.equal(kit.scope.records[5]! & BLADE_SHADOW_RECORD_CLEARED, 0)
})

test("the admission's shader answers as its twin", () => {
  for (const record of [0, 1, 2, 3, 4, 6, 7])
    for (const cost of [
      [10, 1],
      [600, 3],
      [2000, 1],
      [10, 40],
    ] as V2[])
      for (const asked of [
        [0, 0],
        [900, 10],
        [400, 31],
      ] as V2[]) {
        const { run, scope } = recordsRun(1, 64, 2000)
        scope.counters[BLADE_SHADOW_WORD.demand] = bladeShadowDemandWord(asked[0], asked[1])
        const twin = [...scope.counters]
        const ours = bladeShadowAdmitted(record, cost, twin, 64, 2000)
        assert.equal(run.bladeShadowAdmitted(record, cost), ours, `${record} ${cost} ${asked}`)
        assert.deepEqual(scope.counters, twin, `the demand after ${record} ${cost} ${asked}`)
      }
})

test("the still pages' room is the same whatever order the threads promote and list in: a promotion asks the next image's room, never this one's", () => {
  // A room of 2000 cells and 64 items, the moving pages asking 400 cells and 4 items; pages 1 and 2
  // kept still by the room, their dynamic layers cleared at this image.
  const kit = () => {
    const made = recordsRun(4, 64, 2000)
    made.scope.counters[BLADE_SHADOW_WORD.demand] = bladeShadowDemandWord(400, 4)
    made.scope.records[1] = made.scope.records[2] =
      BLADE_SHADOW_RECORD_CLEARED | BLADE_SHADOW_RECORD_DEMOTED
    return made
  }
  // The still pages list first, then the promotions; and the other way.
  const first = kit()
  const before = first.run.bladeShadowStillRoom()
  assert.equal(first.run.bladeShadowPromoted(1, [300, 1]), true)
  const last = kit()
  assert.equal(last.run.bladeShadowPromoted(1, [300, 1]), true, 'held in the half: 700 of 1000')
  assert.deepEqual(last.run.bladeShadowStillRoom(), before, 'the still pages keep their room')
  assert.deepEqual(before, [1600, 60])
  // The promotions still hold together in the moving pages' half: 400 + 300 + 400 is past it.
  assert.equal(last.run.bladeShadowPromoted(2, [400, 1]), false)
  assert.ok(last.run.bladeShadowDemoted(2), 'kept still, asked again at the next image')
  assert.deepEqual(
    bladeShadowDemandOf(last.scope.counters[BLADE_SHADOW_WORD.demand]!),
    [400, 4],
    "the moving pages' demand stands",
  )
})

test('a map drawn uncached is counted with the moving pages: the still pages leave its pages their room', () => {
  const { run } = recordsRun(2, 64, 2000)
  // Page 0 of a map drawn uncached — a second sun that moves —, its dynamic layer cleared at each
  // image, never decided nor admitted; page 1 a cached one recorded still.
  run.bladeShadowMarkCleared(0)
  run.bladeShadowMarkCleared(1)
  for (const phase of COUNTING)
    for (const [at, uncached] of [
      [0, true],
      [1, false],
    ] as const)
      if (run.bladeShadowCounted(at, uncached, phase)) run.bladeShadowCount(at, [600, 2])
  assert.deepEqual(run.bladeShadowStillRoom(), [1400, 62], 'its 600 cells and 2 items kept for it')
})

test("the maps drawn uncached ask the moving pages' half at most: the still pages keep theirs, the cached moving ones a part", () => {
  // A room of 2000 cells and 64 items, its half 1000 and 32. Pages 0 to 2 of a sun that moves, drawn
  // uncached, 600 cells each: past the half together. Page 3 a cached page recorded moving, counted
  // first; page 4 a cached page asking to move; page 5 a cached page kept still.
  const { run, scope } = recordsRun(6, 64, 2000)
  scope.records[3] = BLADE_SHADOW_RECORD_MOVING
  for (const at of [0, 1, 2, 3, 4, 5]) run.bladeShadowMarkCleared(at)
  run.bladeShadowDecide(4, true)
  run.bladeShadowDecide(5, false)
  const pages: { cost: V2; uncached: boolean }[] = [
    { cost: [600, 2], uncached: true },
    { cost: [600, 2], uncached: true },
    { cost: [600, 2], uncached: true },
    { cost: [300, 1], uncached: false },
    { cost: [100, 1], uncached: false },
    { cost: [500, 1], uncached: false },
  ]
  for (const phase of COUNTING)
    pages.forEach(({ cost, uncached }, at) => {
      if (run.bladeShadowCounted(at, uncached, phase)) run.bladeShadowCount(at, cost)
    })
  // The cached page asking to move still finds a part of the half.
  run.bladeShadowSettle(4, pages[4]!.cost)
  assert.equal(run.bladeShadowDemoted(4), false, 'the cached page asking to move admitted')
  assert.deepEqual(
    run.bladeShadowStillRoom(),
    [1000, 60],
    'the still pages keep their half: the moving ones ask 1000 cells and 4 items',
  )
  assert.ok(run.bladeShadowStill(5))
  // Each page held in the half lists with the moving pages; the uncached ones past it after them.
  const phaseOf = (at: number) => LISTING.filter((phase) => run.bladeShadowListing(at, phase))
  for (const at of [0, 3, 4])
    assert.deepEqual(phaseOf(at), [BLADE_SHADOW_PHASE_MOVING], `page ${at} with the moving pages`)
  for (const at of [1, 2])
    assert.deepEqual(phaseOf(at), [BLADE_SHADOW_PHASE_SPILLED], `page ${at} after them`)
  run.bladeShadowLetGo(1)
  assert.deepEqual(phaseOf(1), [BLADE_SHADOW_PHASE_MOVING], 'let go, its spill forgotten')
})

test("a cost the half refuses is never seen by another thread: the moving pages' half holds the same pages whatever order the threads count in", () => {
  // A room of 2000 cells, its half 1000. Page 0 counted first, 600 cells; page 1 asks 600 more,
  // past the half; page 2 asks 300, which the half holds beside page 0's.
  const counted = (order: 'between' | 'after') => {
    const { run, scope, interleave } = recordsRun(3, 64, 2000)
    for (const at of [0, 1, 2]) run.bladeShadowMarkCleared(at)
    run.bladeShadowCount(0, [600, 2])
    const third = () => run.bladeShadowCount(2, [300, 1])
    // Page 2 counted while page 1 is half way through its own count, or after it.
    if (order === 'between') interleave(third)
    run.bladeShadowCount(1, [600, 2])
    if (order === 'after') third()
    return {
      spilled: scope.records.map((r) => (r & BLADE_SHADOW_RECORD_SPILLED) !== 0),
      demand: bladeShadowDemandOf(scope.counters[BLADE_SHADOW_WORD.demand]!),
    }
  }
  const after = counted('after')
  assert.deepEqual(after, { spilled: [false, true, false], demand: [900, 3] })
  assert.deepEqual(counted('between'), after, 'page 2 held whatever the order')
})

test("a cost the items refuse once its cells would hold never moves the cells: the moving pages' half holds the same pages whatever order the threads count in", () => {
  // A room of 2000 cells and 64 items, its half 1000 and 32. Page 0 counted first, 100 cells and
  // 30 items; page 1 asks 500 cells, which the half holds, and 5 items, which it does not; page 2
  // asks 450 cells and 1 item, which the half holds beside page 0's.
  const counted = (order: 'between' | 'after') => {
    const { run, scope, interleave, settle } = recordsRun(3, 64, 2000)
    for (const at of [0, 1, 2]) run.bladeShadowMarkCleared(at)
    run.bladeShadowCount(0, [100, 30])
    const third = () => run.bladeShadowCount(2, [450, 1])
    // Page 2 counted once page 1 took two atomic steps — where its cells would be claimed alone —,
    // or after it.
    if (order === 'between') interleave(third, 2)
    run.bladeShadowCount(1, [500, 5])
    settle()
    if (order === 'after') third()
    return {
      spilled: scope.records.map((r) => (r & BLADE_SHADOW_RECORD_SPILLED) !== 0),
      demand: bladeShadowDemandOf(scope.counters[BLADE_SHADOW_WORD.demand]!),
    }
  }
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

test("a static layer decided still or forgotten never asks to move: the admission's phases find none where no level moves", () => {
  const { run, scope } = recordsRun(64, 64, 2000)
  // Every record the pool's pages may hold before the image, its bits all ways.
  for (let at = 0; at < 64; at++) scope.records[at] = at
  for (let at = 0; at < 64; at++) {
    if (at & 1) run.bladeShadowForget(at)
    else run.bladeShadowDecide(at, false)
  }
  for (let at = 0; at < 64; at++) {
    assert.equal(run.bladeShadowAsks(at), false, `page ${at} asks to move`)
    assert.equal(scope.records[at]! & BLADE_SHADOW_RECORD_PENDING, 0)
  }
  assert.deepEqual(scope.counters, new Array<number>(BLADE_SHADOW_COUNTERS).fill(0), 'none counted')
})
