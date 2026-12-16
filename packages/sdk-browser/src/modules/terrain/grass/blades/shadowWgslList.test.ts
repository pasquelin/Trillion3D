// The blades' shadows' list of a page (`shadowWgsl.ts`, `bladeShadowList`) run on the processor: a page
// listed marks its layer drawn, takes a share of the room at most; the maps' levels as the device reads
// them; a page the room refuses leaves the counters as it found them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslModule } from '../../../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { bladeShadowLevels } from './shadowLevels.ts'
import { bladeShadowBoxCost, bladeShadowDrawnLayer } from './shadow.ts'
import {
  BLADE_SHADOW_MOVING,
  BLADE_SHADOW_STILL,
  BLADE_SHADOW_CAPPED,
  BLADE_SHADOW_FULL,
  BLADE_SHADOW_LISTED,
  BLADE_SHADOW_COUNTERS,
  bladeShadowListWgsl,
  bladeShadowBoxCostWgsl,
  bladeShadowDrawnLayerWgsl,
  bladeShadowLevelsWgsl,
} from './shadowWgsl.ts'
import { type V2 } from './shadowWgsl.fixture.ts'

/** `bladeShadowList` run over a scope of its own: the cells of a metre, the image's room and cells
 *  (`room`, `cells`), the counters and the items, the marks it stores; its listing stopped at half
 *  the room (the still pages', listed first) or at the whole (`limit`). */
function listRun(limit: 'half' | 'whole', room: number, cells: number) {
  type Ref = { get(): number; set(v: number): void }
  // What runs between a thread's first atomic step and its next (`midway`): another thread's work.
  let midway: (() => void) | undefined
  const step = <T>(value: T) => {
    const between = midway
    midway = undefined
    between?.()
    return value
  }
  const scope = {
    uni: { cell: 1 },
    shade: { room, cells },
    counters: new Array<number>(BLADE_SHADOW_COUNTERS).fill(0),
    items: [] as unknown[],
    marks: [] as number[],
    pagedShadowRasterMarksStore: (at: number, value: number) => void scope.marks.push(at, value),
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
  /** `work` run by another thread between the next thread's first atomic step and its second. */
  const interleave = (work: () => void) => {
    midway = work
  }
  const run = shaderRun<{
    bladeShadowList(
      page: number,
      map: number,
      address: number,
      mip: number,
      box: number[],
      y: V2,
      taken: V2,
      mark: number,
      limit: V2,
    ): number[]
  }>(wgslModule(bladeShadowListWgsl), ['bladeShadowList'], scope)
  const most: V2 = limit === 'half' ? [cells / 2, room / 2] : [cells, room]
  const list = (...args: [number, number, number, number, number[], V2, V2, number]) =>
    run.bladeShadowList(...args, most)
  return { run: { bladeShadowList: list }, scope, interleave }
}

test('a page listed marks its layer drawn, takes a share of the room at most, and the still pages half of it', () => {
  // A box of 40 × 40 cells: four items, the page marked drawn at its layer's word for each.
  const { run, scope } = listRun('half', 2048, 1 << 18)
  const listed = run.bladeShadowList(7, 1, 0, 0, [0, 0, 39.5, 39.5], [0, 1], [0, 0], 512 + 7)
  assert.deepEqual(listed, [BLADE_SHADOW_LISTED, 1600, 4])
  assert.equal(scope.items.length, 4)
  assert.deepEqual(scope.marks, [519, 1, 519, 1, 519, 1, 519, 1])
  // A page whose band alone outgrows half the room: cut there, never listed as full.
  const big = listRun('half', 16, 1 << 18)
  const cut = big.run.bladeShadowList(7, 1, 0, 0, [0, 0, 400, 400], [0, 1], [0, 0], 7)
  assert.equal(cut[0], BLADE_SHADOW_CAPPED)
  assert.equal(cut[2], 8, 'half the room')
  assert.equal(big.scope.counters[0], 8)
  // The still pages, listed first, stop at half the image's room together; the moving ones, listed
  // last, go on to the whole.
  const still = listRun('half', 16, 1 << 18)
  still.scope.counters[0] = 8
  assert.equal(
    still.run.bladeShadowList(7, 1, 0, 0, [0, 0, 1, 1], [0, 1], [0, 0], 7)[0],
    BLADE_SHADOW_FULL,
  )
  const moving = listRun('whole', 16, 1 << 18)
  moving.scope.counters[0] = 8
  assert.equal(
    moving.run.bladeShadowList(7, 1, 0, 0, [0, 0, 1, 1], [0, 1], [0, 0], 7)[0],
    BLADE_SHADOW_LISTED,
  )
})

test("each map's levels are read on the device as the processor reads them, under the map's own bias", () => {
  const run = shaderRun<{
    bladeShadowLevels(distance: number, bias: number, wind: number, last: number): number[]
  }>(wgslModule(bladeShadowLevelsWgsl), ['bladeShadowLevels'], {})
  for (const distance of [0, 0.004, 3, 10, 30, 47, 120])
    for (const bias of [0, 0.7, 2.1, 4])
      for (const [wind, last] of [
        [-1, 20],
        [9, 20],
        [99, 11],
        [3, 2],
      ] as const)
        assert.deepEqual(
          run.bladeShadowLevels(distance, bias, wind, last),
          bladeShadowLevels(distance, bias, wind, last),
          `${distance} m, ${bias}, ${wind}, ${last}`,
        )
})

test('a page the room refuses leaves the counters as it found them: the next phase lists from the last written', () => {
  // The still pages' half of the items taken: refused, the items' count unmoved, nor the cells'.
  const items = listRun('half', 16, 1 << 18)
  items.scope.counters[0] = 8
  items.scope.counters[4] = 100
  assert.equal(
    items.run.bladeShadowList(7, 1, 0, 0, [0, 0, 1, 1], [0, 1], [0, 0], 7)[0],
    BLADE_SHADOW_FULL,
  )
  assert.deepEqual([items.scope.counters[0], items.scope.counters[4]], [8, 100])
  // The cells' half taken: refused, both unmoved.
  const cells = listRun('half', 16, 64)
  cells.scope.counters[4] = 32
  assert.equal(
    cells.run.bladeShadowList(7, 1, 0, 0, [0, 0, 1, 1], [0, 1], [0, 0], 7)[0],
    BLADE_SHADOW_FULL,
  )
  assert.deepEqual([cells.scope.counters[0], cells.scope.counters[4]], [0, 32])
  assert.equal(cells.scope.items.length, 0)
})

test("the cells listed never pass the phase's limit: an item that would is refused, one that fills it exactly listed", () => {
  // The still pages' limit, 32 cells, 10 taken: an item of 5 × 5 cells would end at 35.
  const over = listRun('half', 16, 64)
  over.scope.counters[4] = 10
  assert.equal(
    over.run.bladeShadowList(7, 1, 0, 0, [0, 0, 4, 4], [0, 1], [0, 0], 7)[0],
    BLADE_SHADOW_FULL,
  )
  assert.deepEqual([over.scope.counters[0], over.scope.counters[4]], [0, 10])
  // 7 taken: the item ends at 32, the limit itself, and is listed.
  const fills = listRun('half', 16, 64)
  fills.scope.counters[4] = 7
  assert.equal(
    fills.run.bladeShadowList(7, 1, 0, 0, [0, 0, 4, 4], [0, 1], [0, 0], 7)[0],
    BLADE_SHADOW_LISTED,
  )
  assert.equal(fills.scope.counters[4], 32)
})

test('an item the limit refuses is never seen by another thread: the same items listed whatever order the threads list in', () => {
  // A limit of 64 cells, 40 taken: page 1's item of 6 × 5 cells would end at 70, page 2's of 5 × 4
  // at 60, which the limit holds.
  const listed = (order: 'between' | 'after') => {
    const { run, scope, interleave } = listRun('whole', 16, 64)
    scope.counters[4] = 40
    let second = -1
    const third = () => {
      second = run.bladeShadowList(2, 1, 0, 0, [0, 0, 4.5, 3.5], [0, 1], [0, 0], 2)[0]!
    }
    // Page 2 listed while page 1 is half way through its own item, or after it.
    if (order === 'between') interleave(third)
    const first = run.bladeShadowList(1, 1, 0, 0, [0, 0, 5.5, 4.5], [0, 1], [0, 0], 1)[0]
    if (order === 'after') third()
    return { outcomes: [first, second], counters: [scope.counters[0], scope.counters[4]] }
  }
  const after = listed('after')
  assert.deepEqual(after, { outcomes: [BLADE_SHADOW_FULL, BLADE_SHADOW_LISTED], counters: [1, 60] })
  assert.deepEqual(listed('between'), after, 'page 2 listed whatever the order')
})

test('a page is marked drawn in the layer the maps read it from: the dynamic for every pose of a map drawn uncached', () => {
  const run = shaderRun<{ bladeShadowDrawnLayer(pose: number, uncached: boolean): number }>(
    wgslModule(bladeShadowDrawnLayerWgsl),
    ['bladeShadowDrawnLayer'],
    {},
  )
  for (const pose of [BLADE_SHADOW_STILL, BLADE_SHADOW_MOVING])
    for (const uncached of [false, true])
      assert.equal(run.bladeShadowDrawnLayer(pose, uncached), bladeShadowDrawnLayer(pose, uncached))
  assert.equal(bladeShadowDrawnLayer(BLADE_SHADOW_STILL, true), 0, 'uncached: the dynamic')
  assert.equal(bladeShadowDrawnLayer(BLADE_SHADOW_STILL, false), 1)
  assert.equal(bladeShadowDrawnLayer(BLADE_SHADOW_MOVING, false), 0)
})

test('the cost of a box is the cells and the items its listing takes: the shader as its twin', () => {
  const cost = shaderRun<{ bladeShadowBoxCost(box: number[]): number[] }>(
    wgslModule(bladeShadowBoxCostWgsl),
    ['bladeShadowBoxCost'],
    { uni: { cell: 0.25 } },
  )
  for (const box of [
    [0, 0, 0, 0],
    [0.1, 0.2, 7.9, 8.1],
    [-3.3, 1.7, 12.6, 2.2],
    [5, 5, 40.5, 33.25],
  ]) {
    const ours = bladeShadowBoxCost(box, 0.25)
    assert.deepEqual(cost.bladeShadowBoxCost(box), ours, `${box}`)
    // Listed whole, the box takes as many cells and items as it costs.
    const { run } = listRun('half', 1 << 20, 1 << 30)
    const scaled = box.map((v) => v / 0.25)
    assert.deepEqual(
      run.bladeShadowList(7, 1, 0, 0, scaled, [0, 1], [0, 0], 7).slice(1),
      ours,
      `listed ${box}`,
    )
  }
})
