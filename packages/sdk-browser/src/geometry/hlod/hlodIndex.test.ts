// The index of the HLOD cells read as the sources reach it (`hlodIndex.ts`): wherever the
// partition's own functions may ask for a cell, its page is open, and nothing far is.
import test from 'node:test'
import assert from 'node:assert/strict'
import type {
  WorldRootsEntry,
  WorldRootsSlot,
} from '../../../../sdk-core/src/manifest/worldRootsIndex.ts'
import type { PartitionGrid } from '../../../../sdk-core/src/scene/core/tablePartition.ts'
import { composeMatrix4 } from '../../../../math/src/matrix/matrix4Compose.ts'
import { mulberry32, type Random } from '../../../../math/src/sequence/random.ts'
import { inCellFrame } from '../partition/reach.ts'
import { sourceAt } from '../partition/sourceSet.fixture.ts'
import { createHlodIndex } from './hlodIndex.ts'
import { drawnPartition, drawnWorld, HALF, oneOf, pagedIndex, within } from './hlodIndex.fixture.ts'

/** `index` walked from `eye` till it asks for no page, each read as it is asked; the cells closed. */
function settle(
  index: ReturnType<typeof createHlodIndex>,
  { read }: Pick<ReturnType<typeof pagedIndex>, 'read'>,
  eye: ArrayLike<number>,
  held: Iterable<number> = [],
) {
  const closed: number[] = []
  const pages: Parameters<Parameters<typeof index.near>[2]>[0][] = []
  do {
    pages.length = 0
    index.near(
      eye,
      held,
      (page) => pages.push(page),
      (cell) => closed.push(cell),
    )
    for (const page of pages) index.open(page, read(page.slot))
  } while (pages.length)
  return closed
}

/** A root that moves, turns and stretches the world unevenly. */
function drawnRoot(random: Random) {
  const angle = within(random, -3, 3),
    scale = [1, 2, 3].map(() => within(random, 0.3, 3))
  return composeMatrix4(
    new Float64Array(16),
    [within(random, -50, 50), 0, within(random, -50, 50)],
    [0, Math.sin(angle / 2), 0, Math.cos(angle / 2)],
    scale,
  )
}

const ROUNDS = 200

test('every cell the partition asks for has its page open, and so have the cells over it and in it', () => {
  let open = 0,
    all = 0,
    asked = 0
  for (let seed = 1; seed <= ROUNDS; seed++) {
    const random = mulberry32(seed),
      world = drawnWorld(random),
      { source, pulls, wished } = drawnPartition(world, random),
      paged = pagedIndex(world, 6),
      index = createHlodIndex(paged.slots, world.grids, pulls, source),
      root = drawnRoot(random)
    let held: number[] = []
    for (let step = 0; step < 5; step++) {
      const [x, z] = [1.5 * within(random, -HALF, HALF), 1.5 * within(random, -HALF, HALF)],
        turn = within(random, 0, 7),
        axis = [Math.sin(turn), within(random, -0.9, 0.9), Math.cos(turn)],
        local = inCellFrame(root, [x, within(random, 0, 300), z], 0, axis)
      const sources =
        random() < 0.4
          ? [
              sourceAt(within(random, -HALF, HALF), within(random, 0, 200), 0, {
                targetGrids: random() < 0.5 ? [oneOf(random, world.grids).name!] : [],
                targetState: oneOf(random, ['activated', 'loaded'] as const),
              }),
            ]
          : []
      const now = wished(local.eye, local.axis, sources, step, root)
      settle(index, paged, local.eye, held)
      // A cell held since an earlier view stays with what is over it.
      const needed = [...now, ...held]
      for (const cell of needed) {
        for (let at = cell; at >= 0; at = world.cells[at].parent)
          assert.ok(index.entries.has(at), `seed ${seed}, step ${step}: cell ${at} over ${cell}`)
        if (!now.includes(cell)) continue
        for (const child of world.cells)
          if (child.parent === cell && child.actor)
            assert.ok(index.entries.has(child.cell), `seed ${seed}: actor ${child.cell} in ${cell}`)
      }
      held = now.filter(() => random() < 0.3)
      asked += now.length
      open += index.entries.size
      all += world.cells.length
    }
  }
  assert.ok(asked > ROUNDS, 'the worlds wish cells')
  assert.ok(open < 0.8 * all, `${open} entries open of ${all}`)
})

test('pages that land late, in any order and twice, open no cell without those over it, nor leave one', () => {
  for (let seed = 1; seed <= ROUNDS; seed++) {
    const random = mulberry32(seed),
      world = drawnWorld(random),
      { source, pulls, wished } = drawnPartition(world, random),
      paged = pagedIndex(world, 6),
      index = createHlodIndex(paged.slots, world.grids, pulls, source),
      root = drawnRoot(random)
    const sound = (when: string) => {
      for (const { cell, parent } of index.entries.values())
        assert.ok(parent < 0 || index.entries.has(parent), `seed ${seed}, ${when}: ${cell} alone`)
    }
    // Every page asked at each walk, one on its way asked again; some land between two walks.
    const coming: Parameters<Parameters<typeof index.near>[2]>[0][] = []
    let held: number[] = []
    const walk = (at: number[], turns: number) => {
      const { eye, axis } = inCellFrame(root, at, 0, [0, 0, -1]),
        now = wished(eye, axis, [], 1, root)
      for (let turn = 0; turn < turns; turn++) {
        index.near(
          eye,
          held,
          (page) => coming.push(page),
          () => {},
        )
        sound('walked')
        for (let k = coming.length * random(); k > 0; k--) {
          const [page] = coming.splice(Math.floor(coming.length * random()), 1)
          if (page) index.open(page, paged.read(page.slot))
          sound('landed')
        }
        held = now.filter((cell) => index.entries.has(cell) && random() < 0.3)
      }
      return { eye, now }
    }
    for (let step = 0; step < 6; step++)
      walk([within(random, -HALF, HALF), 50, within(random, -HALF, HALF)], 3)
    // All landed: what the last view asks is there; far from it all, what is always held alone.
    const { eye, now } = walk([0, 50, 0], 1)
    for (const page of coming.splice(0)) index.open(page, paged.read(page.slot))
    settle(index, paged, eye, held)
    for (const cell of now) assert.ok(index.entries.has(cell), `seed ${seed}: ${cell} wished`)
    const far = inCellFrame(root, [1e7, 0, 1e7], 0, [0, 0, -1]).eye,
      fresh = createHlodIndex(paged.slots, world.grids, pulls, source)
    settle(index, paged, far)
    settle(fresh, paged, far)
    const cells = (of: typeof index) => [...of.entries.keys()].sort((a, b) => a - b)
    assert.deepEqual(cells(index), cells(fresh), `seed ${seed}: nothing left behind`)
  }
})

/** Two pages of one cell each on one flat grid reached within 10 m, 100 m apart on x, and an actor
 *  always loaded over the first. */
function twoPages() {
  const grid = { cell: 10, range: 10, level: 1, main: false, flat: true } as PartitionGrid
  const slot = (x: number, range: number) =>
    ({
      lists: 'cells',
      cells: 1,
      range,
      bounds: [x, 0, 0, x + 1, 1, 1],
    }) as unknown as WorldRootsSlot
  const slots = [slot(0, 10), slot(100, 10), slot(0, Infinity)],
    parents = [2, -1, -1]
  const read = (at: WorldRootsSlot) => {
    const cell = slots.indexOf(at)
    return { slots: [], entries: [{ cell, parent: parents[cell] } as WorldRootsEntry] }
  }
  const source = { farthest: ({ range }: Pick<PartitionGrid, 'range'>) => range, others: undefined }
  return { index: createHlodIndex(slots, [grid], [null], source), grid, read }
}

test('a page opens within the reach, closes past the keep radius, and stays while a cell needs it', () => {
  const { index, read } = twoPages(),
    open = () => [...index.entries.keys()].sort()
  assert.deepEqual(settle(index, { read }, [0, 0, 0]), [])
  assert.deepEqual(open(), [0, 2], 'near, and always loaded')
  assert.deepEqual(
    settle(index, { read }, [-12, 0, 0]),
    [],
    'past the reach, within the keep radius',
  )
  assert.deepEqual(settle(index, { read }, [100, 0, 0], [0]), [], 'held')
  assert.deepEqual(open(), [0, 1, 2])
  assert.deepEqual(settle(index, { read }, [100, 0, 0]), [0])
  assert.deepEqual(open(), [1, 2])
  settle(index, { read }, [0, 0, 0])
  assert.deepEqual(open(), [0, 2], 'read again')
})

test('a grid range written while the world runs moves the reach, never which grids a page is of', () => {
  const { index, grid, read } = twoPages()
  grid.range = 60
  settle(index, { read }, [50, 0, 0])
  assert.deepEqual([...index.entries.keys()].sort(), [0, 1, 2])
})

test('a page past its reach but kept lets go of the pages under it past their keep radius', () => {
  const grids = [10, 100].map((range) => ({ cell: 10, range, level: 1, flat: true }))
  const slot = (lists: string, range: number) =>
    ({ lists, cells: 1, range, bounds: [0, 0, 0, 1, 1, 1] }) as unknown as WorldRootsSlot
  const [over, under] = [slot('pages', 100), slot('cells', 10)]
  const read = (at: WorldRootsSlot) =>
    at === over
      ? { slots: [under], entries: [] }
      : { slots: [], entries: [{ cell: 0, parent: -1 } as WorldRootsEntry] }
  const source = { farthest: ({ range }: Pick<PartitionGrid, 'range'>) => range, others: undefined }
  const index = createHlodIndex([over], grids as unknown as PartitionGrid[], [null, null], source)
  settle(index, { read }, [0, 0, 0])
  assert.deepEqual([...index.entries.keys()], [0])
  assert.deepEqual(settle(index, { read }, [-120, 0, 0]), [0], 'the page over it still kept')
})
