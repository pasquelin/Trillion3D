import test from 'node:test'
import assert from 'node:assert/strict'
import { Group, Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { createCellBoxes } from './boxes.ts'
import { openAll, paged } from './paged.fixture.ts'
import { createCellIndex } from './cellIndex.ts'
import { createCellPlan } from './plan.ts'
import { directionInCellFrame, inCellFrame, sourcesDistance, vectorInCellFrame } from './reach.ts'
import { createCellView } from './cellView.ts'
import { loadsBefore, type LoadingCell } from './loadOrder.ts'
import { createLoadSlots } from './loadSlots.ts'
import { PRIORITY_VISIBLE } from '../streaming/priority.ts'
import { createStreamingSource } from './source.ts'
import { createSlowStreaming } from './slowStreaming.ts'
import { fileUnit } from './unitKeys.ts'
import { resolveWorldStreaming } from '../../../../sdk-core/src/contracts/worldStreamingOptions.ts'

const cell = (x: number) => ({ bounds: [x, 0, 0, x + 1, 1, 1] })
/** The plan of cells under the scene root, each one box, found through their index, the grids
 *  loading within `range`, seen from `eye` with no heading, `loading` cells loading at once (one
 *  by default): the cells that leave, and the files read this frame. */
function planBoxes(
  cells: { bounds: number[] }[],
  eye: number[],
  range: number,
  held: ReadonlySet<number>,
  loading = 1,
  extra: LoadingCell[] = [],
) {
  const boxes = createCellBoxes([], new Object3D(), [])
  boxes.refresh()
  const records = cells.map(({ bounds }, at) => ({
    ...{ url: `${at}.json`, sha256: '', bytes: 1, meshes: [[0, 1] as const], meshPages: [] },
    parents: [[null, bounds] as const],
  }))
  const { partition, files } = paged(records, 1, undefined, undefined, [range, range, range])
  const index = createCellIndex(partition.pages, 'https://cache.test/', boxes)
  openAll(index, files)
  const streaming = resolveWorldStreaming({ worldStreamingMaxLoadingCells: loading })
  const source = createStreamingSource(streaming, partition)
  source.set(eye, [0, 0, 0])
  const placed = new Map([...held].map((c) => [c, c]))
  // Each cell its own HLOD 0 cell (`paged`).
  const plan = createCellPlan(index, source)
  const { leave, waiting } = plan.plan(eye, partition.hlod.grids, placed)
  const slots = createLoadSlots(streaming, partition.scheme)
  for (const page of extra) waiting.push(page)
  slots.admit(waiting, false)
  const grids = partition.hlod.grids
  return { leave: [...leave], visible: [...plan.files(slots, placed)], plan, slots, grids, placed }
}
test('a sheared root reads every cell the world reach holds, by its least singular value', () => {
  // `(x, y, z) → (x + y, y, z)`: every column is at least 1 long, yet it shrinks the direction
  // `(1, −0.618…, 0)` by 0.618…, the golden ratio's inverse.
  const shear = [1, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  const local = [1, (1 - Math.sqrt(5)) / 2, 0]
  const world = Math.hypot(local[0] + local[1], local[1], local[2])
  const { eye, reach } = inCellFrame(shear, [0, 0, 0], world)
  assert.ok(Math.hypot(...local) <= reach * (1 + 1e-12), `${Math.hypot(...local)} > ${reach}`)
  assert.deepEqual(eye, [0, 0, 0])
  const flat = [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  assert.equal(inCellFrame(flat, [0, 0, 0], 1).reach, Infinity, 'a flattened root reads all')
  // So nearly flat its inverse overflows: it reads all too, rather than throw.
  const nearlyFlat = flat.map((value, at) => (at === 5 ? 1e-310 : value))
  assert.deepEqual(inCellFrame(nearlyFlat, [1, 2, 3], 1), {
    eye: [0, 0, 0],
    reach: Infinity,
    axis: [0, 0, 0],
  })
})

test('a root that scales stretches a vector as it does and keeps a direction unit', () => {
  // The root at a hundredth: a distance of the world is a hundred times longer in the cells' frame.
  const hundredth = [0.01, 0, 0, 0, 0, 0.01, 0, 0, 0, 0, 0.01, 0, 5, 0, 0, 1]
  const near = (got: number[], want: number[]) =>
    assert.ok(
      got.every((value, at) => Math.abs(value - want[at]) < 1e-9),
      `${got} vs ${want}`,
    )
  near(vectorInCellFrame(hundredth, [1.5, 0, -2]), [150, 0, -200])
  near(directionInCellFrame(hundredth, [3, 0, 4]), [0.6, 0, 0.8])
  const flat = [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  assert.deepEqual(vectorInCellFrame(flat, [1, 1, 1]), [0, 0, 0], 'a flattened root: none')
  assert.deepEqual(directionInCellFrame(flat, [1, 1, 1]), [0, 0, 0])
})

test('the view measures its velocity in the world and counts the moves of its frame', () => {
  const root = new Group()
  root.scale.set(0.01, 0.01, 0.01)
  const boxes = { refresh() {}, stretch: new Map(), moves: 0 }
  const partition = { cube: 1, hlod: { grids: [] } } as never
  const view = createCellView(root, {}, boxes, partition, {} as never, [])
  const axis = [0, 0, -1],
    up = [0, 1, 0]
  assert.deepEqual([...view([0, 0, 0], axis, up, 10).velocity], [0, 0, 0], 'seen the first time')
  // 1.5 m of the world in 16 ms is 150 units of the cells' frame: past 100 there, not in the world.
  const [along] = view([1.5, 0, 0], axis, up, 10.016).velocity
  assert.ok(Math.abs(along - 9375) < 1e-6, `${along} units a second in the cells' frame`)
  // A jump of 150 m of the world is a teleport, the average starts again.
  assert.deepEqual([...view([151.5, 0, 0], axis, up, 10.032).velocity], [0, 0, 0], 'a jump')
  const moves = view([151.5, 0, 0], axis, up, 10.048).moves
  assert.equal(view([151.5, 0, 0], axis, up, 10.064).moves, moves, 'a frame that stands')
  root.position.x = 5
  assert.equal(view([151.5, 0, 0], axis, up, 10.08).moves, moves + 1, 'the scene root moved')
  boxes.moves = 3
  assert.equal(view([151.5, 0, 0], axis, up, 10.096).moves, moves + 4, 'and a core parent did')
})

test('the distance to a cell is the distance to its box', () => {
  // Written into a record (`sourcesDistance`), at the place asked, the others left.
  const out = new Float64Array([7, -1, 7])
  const distance = (bounds: number[], eye: number[]) => (
    sourcesDistance(out, 1, bounds, eye),
    out[1]
  )
  assert.equal(distance([0, 0, 0, 1, 1, 1], [0.5, 0.5, 0.5]), 0, 'inside')
  // In 2D, glTF's up dropped: a grid's range is a ground distance, a height never unloads a cell.
  assert.equal(distance([0, 0, 0, 1, 1, 1], [4, 50, 5]), 5)
  // A cell under two parents is as near as its nearest box, never the box around both.
  const split = [0, 0, 0, 1, 1, 1, 100, 0, 0, 101, 1, 1]
  assert.equal(distance(split, [50, 0.5, 0.5]), 49)
  assert.deepEqual([out[0], out[2]], [7, 7], 'the record written at its place alone')
})

test('cells are read nearest first within their range, and leave further', () => {
  const cells = [cell(40), cell(3), cell(10), cell(200)]
  const range = 20
  const { visible, leave } = planBoxes(cells, [0, 0.5, 0.5], range, new Set())
  assert.deepEqual(visible, [1], 'nearest first; the ones past the range wait')
  assert.deepEqual(leave, [])
  assert.deepEqual(planBoxes(cells, [0, 0.5, 0.5], range, new Set([1])).visible, [2], 'then next')
  // Held, a cell within the range stays; past it, it leaves.
  const near = planBoxes([cell(range - 1), cell(range + 1)], [0, 0.5, 0.5], range, new Set([0, 1]))
  assert.deepEqual([near.visible, near.leave], [[], [1]])
  // A cell far wider than the range is kept while its box meets the range's sphere.
  const wide = { ...cell(0), bounds: [0, 0, 0, 1000, 1, 1] }
  assert.deepEqual(planBoxes([wide], [1000 + range + 1, 0.5, 0.5], range, new Set([0])).leave, [0])
  assert.deepEqual(planBoxes([wide], [1000 + range - 1, 0.5, 0.5], range, new Set([0])).leave, [])
})

test('a placed file kept only while its HLOD 0 cell is visible is counted, a replay empties the lists', () => {
  // The far cell, past the range, is no longer wished: it leaves, unless the world DAG says its
  // HLOD 0 cell is still visible; then it stays and the plan counts it.
  const eye = [0, 0.5, 0.5]
  const { plan, grids, placed } = planBoxes([cell(3), cell(200)], eye, 20, new Set([0, 1]))
  const seen = plan.plan(eye, grids, placed, undefined, { visible: () => true })
  assert.deepEqual([[...seen.leave], seen.holds.length], [[], 1])
  const gone = plan.plan(eye, grids, placed, undefined, { visible: () => false })
  assert.deepEqual([[...gone.leave], gone.holds.length], [[1], 0])
  // A frame that makes no plan goes on with the last one, what leaves and what waits emptied.
  gone.waiting.push({ key: 5, extent: 1, level: 0, priority: 0, distance: 0, raw: 0 })
  const same = plan.replay()
  assert.equal(same, gone)
  assert.deepEqual([same.leave.length, same.waiting.length, same.holds.length], [0, 0, 0])
  assert.deepEqual([...plan.plan(eye, grids, placed, undefined, { visible: () => true }).leave], [])
  assert.equal(plan.replay().holds.length, 1, 'what the last plan held, it holds')
})

test('the cells load coarse first, then by priority, then nearest, a tie by the lower key', () => {
  const at = (
    key: number,
    level: number,
    priority: number,
    distance: number,
    extent = 2 ** level,
  ): LoadingCell => ({ key, extent, level, priority, distance, raw: distance })
  const cells = [
    at(5, 0, 0, 0.1),
    at(4, 1, 0, 0.9),
    at(3, 0, 1, 0),
    at(2, 0, 0, 0.1),
    at(1, 0, 0, 0.05),
    at(6, 0, 0, 0.5, 8),
  ]
  const order = (scheme: 'hashSet' | 'spatialHash', list: LoadingCell[]) =>
    list.toSorted(loadsBefore(resolveWorldStreaming({}), scheme)).map(({ key }) => key)
  // Loose grids rank by level, square ones by the width of the cell; a lower priority comes
  // before a nearer cell, and two cells as near as each other load by their key.
  assert.deepEqual(order('hashSet', cells), [4, 1, 2, 5, 6, 3])
  assert.deepEqual(order('spatialHash', cells), [6, 4, 1, 2, 5, 3])
  for (const scheme of ['hashSet', 'spatialHash'] as const)
    assert.deepEqual(order(scheme, cells.toReversed()), order(scheme, cells), 'listed in any order')
})

test('the files are read in the order the cells loading started: the nearest first, whatever the order they were met in', () => {
  const cells = [cell(15), cell(3), cell(10), cell(40)]
  const { visible } = planBoxes(cells, [0, 0.5, 0.5], 20, new Set(), 3)
  assert.deepEqual(visible, [1, 2, 0], 'three slots: the three within the range, nearest first')
})

test('the files and the holds of the cells loading read in one order, by the turn of their units', () => {
  const cells = [cell(15), cell(3), cell(10), cell(40)]
  // An HLOD cell above them is wished too, the coarser: its unit ranks before the files' — it
  // holds actors, not files —, though it was met after them, and starts with them.
  const hold = { key: 100, extent: 1000, level: 1, priority: 0, distance: 0, raw: 0 }
  const { visible, plan, slots } = planBoxes(cells, [0, 0.5, 0.5], 20, new Set(), 4, [hold])
  assert.deepEqual(visible, [1, 2, 0], 'the files keep the order of their units')
  const priorities = visible.map((file) => plan.priority(file)!)
  assert.deepEqual(
    priorities,
    priorities.toSorted((a, b) => a - b),
    'each after the one before',
  )
  assert.ok(slots.priorityOf(hold.key) < priorities[0], 'the coarser unit reads before its files')
  assert.ok(
    priorities.every((priority) => priority < PRIORITY_VISIBLE),
    'ahead of the pages',
  )
  assert.equal(plan.priority(999), undefined, 'a file no unit loading names has none')
  assert.ok(slots.priorityOf() > priorities.at(-1)!, 'a read of no unit comes after them')
})

test('a cell file streams within the loading range of the main grid its record names', () => {
  const boxes = createCellBoxes([], new Object3D(), [])
  boxes.refresh()
  // Three files of no HLOD layer, 5 and 50 m from the eye: on the first main grid, loading within
  // 10 m, on a second, within 100 m (`main` 1), and on the first again.
  const file = (x: number, main?: number) => ({
    ...{ url: `${x}-${main}.json`, sha256: '', bytes: 1, meshes: [[0, 1] as const], meshPages: [] },
    ...{ parents: [[null, [x, 0, 0, x + 1, 1, 1]] as const], hlod: null, main },
  })
  const records = [file(50), file(50, 1), file(5)]
  const { partition, files } = paged(records, 1, undefined, undefined, [10, 100, 1000])
  const index = createCellIndex(partition.pages, 'https://cache.test/', boxes)
  openAll(index, files)
  const source = createStreamingSource(resolveWorldStreaming({}), partition)
  const eye = [0, 0.5, 0.5]
  source.set(eye, [0, 0, 0])
  const plan = createCellPlan(index, source)
  const { alone, main, waiting } = plan.plan(eye, partition.hlod.grids, new Map())
  assert.deepEqual([...main.keys()].sort(), [1, 2], 'each cell wished within its own grid')
  assert.deepEqual([...alone.keys()].sort(), [1, 2])
  assert.deepEqual(waiting.map(({ key }) => key).sort(), [1, 2].map(fileUnit))
})

test('a cell is wished from above or in space as its own grid lies flat or not', () => {
  const grids = [
    { range: 100, level: 0, main: true, flat: true },
    { range: 100, level: 0, main: true, flat: false },
  ]
  const source = createStreamingSource(resolveWorldStreaming({}), {
    scheme: 'hashSet',
    hlod: { grids },
  })
  source.set([0, 0, 0], [0, 0, -1])
  // 200 m above the eye and on it on the ground, within 100 m: its footprint meets a flat grid's
  // circle, a grid cut in space does not reach it.
  const above = [0, 200, 0, 10, 210, 10]
  assert.deepEqual(
    grids.map((grid) => source.meets(above, 0, grid)),
    [true, false],
  )
})

test('a cell file is weighed against the blocking flag and the range of its own main grid', () => {
  const grid = (range: number, blocks: boolean) => ({
    ...{ cell: 128, range, priority: 0, level: 0, blocks },
    ...{ files: true, main: true, flat: true },
  })
  // Grid 0 blocks within 100 m; grid 1 never; grid 2 blocks within 400 m.
  const grids = [grid(100, true), grid(400, false), grid(400, true)]
  const source = createStreamingSource(resolveWorldStreaming({}), {
    scheme: 'hashSet',
    hlod: { grids },
  })
  const mains = new Map([
    [7, 1],
    [8, 2],
    [9, 0],
  ])
  const slow = createSlowStreaming(resolveWorldStreaming({}), 'hashSet', grids, source, {
    shown: () => false,
    mainOf: (cell) => mains.get(cell)!,
  })
  // Each 50 m from the eye: ratios 50/400 on grid 2 (under 0.25: blocks), 50/100 on grid 0 (not),
  // and none on grid 1, which does not block.
  const wished = new Map([7, 8, 9].map((cell) => [cell, [50, 0, 0, 60, 10, 10]]))
  const waits = slow.weigh([0, 0, 0], wished, false)
  assert.deepEqual([...waits], [8])
  // Every grid that blocks is a main one; none blocks, nothing is weighed.
  const quiet = createSlowStreaming(
    resolveWorldStreaming({}),
    'hashSet',
    [grid(100, false)],
    source,
    {
      shown: () => false,
      mainOf: () => 0,
    },
  )
  assert.equal(quiet.weigh([0, 0, 0], wished, false).size, 0)
  // A radius under the tolerance (1e-10 m, the shape's own) gives the largest ratio, so
  // the cell never blocks; over it, a cell the eye stands in does, however small the radius.
  const tiny = (range: number) => {
    const sized = [grid(range, true)],
      view = createStreamingSource(resolveWorldStreaming({}), {
        scheme: 'hashSet',
        hlod: { grids: sized },
      })
    const own = createSlowStreaming(resolveWorldStreaming({}), 'hashSet', sized, view, {
      shown: () => false,
      mainOf: () => 0,
    })
    return own.weigh([0, 0, 0], new Map([[7, [-1, -1, -1, 1, 1, 1]]]), false).size
  }
  assert.deepEqual([tiny(5e-11), tiny(5e-10)], [0, 1])
})
