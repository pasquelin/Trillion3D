// The pages of a reference's world field are given in the order of their tiles (`settlePages`, #1573): the device runs the groups of
// `allocatePages` in any order, and a page's place in the atlas changes the rounding of a filtered read of it, so a reference drawn
// twice met two layouts of the field and its light differed by a display step on some pixels.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { ALLOCATE_ENTRIES, ALLOCATE_SHADER } from './allocateWgsl.ts'
import { ALLOCATE_ORDERED_SHADER, SETTLE_ENTRY } from './allocateOrderedWgsl.ts'
import { CONTROL, LISTED } from './clipmapBlock.ts'

type V = number[]
const INVALID = 0xffffffff
const SIDE = 4
const PAGES = 24
const TILES = SIDE ** 3
/** Where the lists of tiles begin in the tiles' buffer: those to update, then those composed. */
const LISTS = [8, 8 + 2 * TILES] as const

/** The block of the clipmap `rank` of a pass of two, each its own part of the tables. */
const clipOf = (rank: number) => ({
  ...{ pageGrid: [SIDE, SIDE, SIDE], offsetZ: rank * SIDE, packed: rank, maxPages: PAGES },
  ...{ tiles: [...LISTS, 0], flags: 0, influenceRadius: 1, pageWorldRadius: 0 },
  ...{ pageToPageScale: 1 / SIDE, pageToPageBias: 0.5 / SIDE, uvAddMul: [0, 0, 0, 1] },
  ...{ translationHigh: [0, 0, 0], translationLow: [0, 0, 0], pageWorldExtent: [0, 0, 0] },
  ...{ cullHeader: 0, cullArray: 0, cullGrid: [1, 1, 1] },
})

/** The field's tables and lists, and an update of them by the program of a play or of a reference. */
function field(ordered: boolean) {
  const table = new Uint32Array(TILES * 2).fill(INVALID)
  const lists = Uint32Array.from({ length: PAGES + 2 * TILES }, (_, at) =>
    at < PAGES ? PAGES - 1 - at : 0,
  )
  const control = new Uint32Array(64),
    tiles = new Uint32Array(8 + 4 * TILES)
  control[CONTROL.freeAllocator] = PAGES
  const clips = [clipOf(0), clipOf(1)]
  const at = ([x, y, z]: V) => (z * SIDE + y) * SIDE + x
  let holds = false
  /** The distances the group's other threads found: a surface at the page's centre, or none within reach. */
  const minDistances = new Proxy([] as number[], {
    get: (_, thread) => (thread === 'length' ? 64 : holds ? 0 : 9),
    set: () => true,
  })
  const kit = shaderRun<Record<string, (...args: unknown[]) => void>>(
    ordered ? ALLOCATE_ORDERED_SHADER : ALLOCATE_SHADER,
    ordered ? [ALLOCATE_ENTRIES.allocate, SETTLE_ENTRY] : [ALLOCATE_ENTRIES.allocate],
    {
      ...{ clips, clip: clips[0], tiles, lists, control, minDistances, listedTiles: 0 },
      ...{ cullGrid: new Uint32Array(8), pageTable: table, workgroupBarrier() {} },
      workgroupUniformLoad: () => tiles[LISTED.pages],
      textureLoad: (from: Uint32Array, coord: V) => [from[at(coord)], 0, 0, 0],
      textureStore: (to: Uint32Array, coord: V, value: V) => void (to[at(coord)] = value[0]),
    },
  )
  return {
    /** The tiles `updated` — a rank and its grid's index — brought level, those `held` holding a surface, in the order given: the
     *  free list's words left, and the tiles listed for the composition. */
    update(updated: readonly V[], held: (tile: V) => boolean) {
      control[CONTROL.composedTiles] = control[CONTROL.returnAllocator] = 0
      tiles[LISTED.pages] = updated.length
      updated.forEach(([rank, k], n) => {
        const grid = [k % SIDE, Math.floor(k / SIDE) % SIDE, Math.floor(k / SIDE ** 2)]
        tiles[LISTS[0] + n] = grid[0] | (grid[1] << 8) | (grid[2] << 16) | (rank << 24)
      })
      updated.forEach((tile, n) => {
        holds = held(tile)
        kit[ALLOCATE_ENTRIES.allocate]([n, 0, 0], [0, 0, 0], [updated.length, 1, 1])
      })
      if (ordered) kit[SETTLE_ENTRY]()
      const returned = control[CONTROL.returnAllocator]
      // What `setupReturnArgs` and `returnToFreeList` do after a play's groups.
      let free = Math.max(control[CONTROL.freeAllocator] | 0, 0)
      for (let k = 0; k < returned; k++) lists[free++] = lists[PAGES + k]
      control[CONTROL.freeAllocator] = free
      const composed = tiles.slice(LISTS[1], LISTS[1] + control[CONTROL.composedTiles])
      return { free: [...lists.slice(0, free)], composed: [...composed] }
    },
    table,
  }
}

const EVERY: V[] = [0, 1].flatMap((rank) => Array.from({ length: TILES }, (_, k) => [rank, k]))
/** Two updates of the field, the second of a part of it that gives pages back and takes others, the groups in the order `order` puts. */
function updates(ordered: boolean, order: (tiles: V[]) => V[]) {
  const drawn = field(ordered)
  const first = drawn.update(order(EVERY), ([rank, k]) => (k + rank) % 7 === 0)
  const second = drawn.update(
    order(EVERY.filter(([, k]) => k > 20)),
    ([rank, k]) => (k + rank) % 5 === 0,
  )
  return { first, second, table: [...drawn.table] }
}
const forward = (tiles: V[]) => tiles
const reversed = (tiles: V[]) => [...tiles].reverse()

test("a reference's field gives the same pages whatever the order of the groups", () => {
  const drawn = updates(true, forward)
  assert.ok(drawn.first.composed.length > 10 && drawn.second.free.length > 0)
  assert.deepEqual(updates(true, reversed), drawn)
})

test('in order, the field gives what a play gives when its groups run in the order of their tiles', () => {
  assert.deepEqual(updates(true, forward), updates(false, forward))
})

test("a play's pages follow the order of the groups: what a reference's kernel is for", () => {
  assert.notDeepEqual(updates(false, reversed).table, updates(false, forward).table)
})

test('a field out of pages leaves the tiles past the last page empty, and gives none twice', () => {
  const drawn = field(true)
  const { free, composed } = drawn.update(EVERY, () => true)
  const given = [...drawn.table].filter((page) => page !== INVALID)
  assert.deepEqual([free.length, composed.length, given.length], [0, PAGES, PAGES])
  assert.equal(new Set(given).size, PAGES)
})
