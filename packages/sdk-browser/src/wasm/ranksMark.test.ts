// The retained ranks' kernel through the built module (`page-codec-wasm/src/wasm/ranks.rs`): the
// three lists are read where they live, each by its own offset at its own length, in the order
// bootstrap, shown, cut — three lists of distinct pages and lengths, so a list read in another's
// place, one word off or at another's length marks other ranks. A list or a table misaligned, at
// address 0, past the memory or over a block the kernel writes, and those blocks over one another,
// trap before anything is read.
import test from 'node:test'
import assert from 'node:assert/strict'
import { sdkWasm } from './sdkWasm.fixture.ts'
import { reserveArena, type Arena } from './wasmArena.ts'

/** Six ranks, rank 5 untabled; ten packed pages, page 6 without a rank. */
const RANK_OF = [0, 1, 2, 3, 4, 5, -1, 1, 3, 5]
/** Rank r's bundles: 1 after 0, 2 after 4 and a bundle without a rank, 3 after 1 and 2. */
const STARTS = [0, 0, 1, 3, 5, 5, 5]
const RANKS = [0, 4, -1, 1, 2]
const TABLED = [1, 1, 1, 1, 1, 0]
/** The pages closed from their own bundles: page 5 and 9 (rank 5), page 6 (no rank). */
const PAGE_STARTS = [0, 0, 0, 0, 0, 0, 1, 2, 2, 2, 4]
const PAGE_RANKS = [3, 4, 0, 2]
const CAPACITY = TABLED.length

/** The catalogue's tables and the pass's blocks, each its own block of one reservation. */
function catalogue() {
  const lengths = [RANK_OF, STARTS, RANKS, TABLED, PAGE_STARTS, PAGE_RANKS].map((t) => t.length)
  const arena = reserveArena(sdkWasm, [
    ...lengths.map((length) => ({ type: 'i32', length }) as const),
    // passes, closed, marked, then the offsets of the three lists and their lengths.
    ...[CAPACITY, CAPACITY, CAPACITY, 3, 3].map((length) => ({ type: 'u32', length }) as const),
  ])!
  const blocks = arena.blocks()
  ;[RANK_OF, STARTS, RANKS, TABLED, PAGE_STARTS, PAGE_RANKS].forEach((table, at) =>
    blocks[at].view.set(table),
  )
  return arena
}

/** `pages` in a reservation of its own. */
function listOf(pages: readonly number[]) {
  const arena = reserveArena(sdkWasm, [{ type: 'i32', length: pages.length }])!
  arena.blocks()[0].view.set(pages)
  return arena
}

/** The place of an argument of `ranks_mark`: `tabled`, then `passes`, `closed` and `marked`. */
const ARG = { tabled: 4, passes: 9, closed: 10, marked: 13 } as const

/** One pass `pass` over `lists` — each at its byte offset, `lens` words long —, its marks; `moved`
 *  hands blocks at other offsets, by their argument's place (`ARG`). */
function mark(
  c: Arena,
  pass: number,
  offsets: readonly number[],
  lens: readonly number[],
  moved: { [at: number]: number } = {},
) {
  const b = c.blocks()
  b[9].view.set(offsets)
  b[10].view.set(lens)
  const args = [
    b[0].offset,
    RANK_OF.length,
    ...[1, 2, 3, 4, 5, 9, 10, 6, 7].map((k) => b[k].offset),
  ]
  args.push(pass, CAPACITY, b[8].offset)
  for (const [at, offset] of Object.entries(moved)) args[Number(at)] = offset
  const count = (sdkWasm.ranks_mark as (...words: number[]) => number)(...args)
  return Array.from(c.blocks()[8].view.subarray(0, count))
}

const at = (list: Arena) => list.blocks()[0].offset

test('each list is read where it lives, at its length: bootstrap, shown, then the cut and its bundles', () => {
  const c = catalogue()
  const bootstrap = listOf([4]),
    shown = listOf([6, 2]),
    cut = listOf([9, 8, 3])
  try {
    const lists = [at(bootstrap), at(shown), at(cut)]
    // 4, then 2 (page 6 names no rank), then the cut's 5 and 3; page 9 closes rank 5 from its own
    // bundles (0, 2), page 8 rank 3 from the table (1, 2), page 3 finds rank 3 closed.
    assert.deepEqual(mark(c, 1, lists, [1, 2, 3]), [4, 2, 5, 3, 0, 1])
    const b = c.blocks()
    assert.deepEqual(Array.from(b[6].view), [1, 1, 1, 1, 1, 1], 'every rank stamped marked')
    assert.deepEqual(Array.from(b[7].view), [0, 0, 0, 1, 0, 1], 'ranks 3 and 5 stamped closed')
    // The next pass: the cut's last page alone, read inside its list: page 3 closes rank 3.
    assert.deepEqual(mark(c, 2, [0, 0, at(cut) + 8], [0, 0, 1]), [3, 1, 2])
    assert.deepEqual(mark(c, 3, [at(cut), at(bootstrap), at(shown)], [3, 1, 2]), [5, 3, 4, 2])
  } finally {
    for (const arena of [c, bootstrap, shown, cut]) arena.freed()
  }
})

test('a list of no page may name any offset', () => {
  const c = catalogue()
  try {
    assert.deepEqual(mark(c, 1, [3, 0xfffffff0, c.blocks()[8].offset], [0, 0, 0]), [])
  } finally {
    c.freed()
  }
})

test('a list misaligned, or over a block the kernel writes, traps before any mark', () => {
  const c = catalogue()
  const list = listOf([1, 2])
  try {
    const b = c.blocks()
    const traps = (offsets: number[], lens: number[]) =>
      assert.throws(() => mark(c, 1, offsets, lens), WebAssembly.RuntimeError)
    traps([at(list) + 1, 0, 0], [1, 0, 0])
    traps([0, at(list) + 2, 0], [0, 1, 0])
    for (const written of [6, 7, 8]) traps([0, 0, b[written].offset], [0, 0, 1])
    // A list on the last word of `passes`.
    traps([0, 0, b[7].offset - 4], [0, 0, 1])
    assert.deepEqual(mark(c, 2, [at(list), 0, 0], [2, 0, 0]), [1, 2], 'the module still marks')
  } finally {
    c.freed()
    list.freed()
  }
})

test('a block at address 0, past the memory, over a written one or under a table traps before any mark', () => {
  const c = catalogue()
  const list = listOf([0])
  try {
    const b = c.blocks(),
      end = sdkWasm.memory.buffer.byteLength
    // Page 0's rank, 0, has no bundle: each pass below writes one stamp and one mark, if it runs.
    const traps = (offsets: number[], moved: { [at: number]: number }) =>
      assert.throws(() => mark(c, 1, offsets, [0, 0, 1], moved), WebAssembly.RuntimeError)
    traps([0, 0, 0], {})
    traps([0, 0, at(list)], { [ARG.marked]: 0 })
    // `passes` on the memory's last word: its first stamp would land inside, the rest past it.
    traps([0, 0, at(list)], { [ARG.passes]: end - 4 })
    traps([0, 0, at(list)], { [ARG.closed]: b[6].offset })
    traps([0, 0, at(list)], { [ARG.marked]: b[7].offset + 4 })
    traps([0, 0, at(list)], { [ARG.tabled]: b[6].offset })
    assert.deepEqual(mark(c, 2, [0, 0, at(list)], [0, 0, 1]), [0], 'the module still marks')
  } finally {
    c.freed()
    list.freed()
  }
})

test('a list one byte off whose misread word is a page, or `passes` whose end passes 2^32, traps before any mark', () => {
  const c = catalogue()
  // Two zero words: read one byte off, the first still names page 0, whose rank would be marked.
  const zeros = listOf([0, 0]),
    // Page 4's rank, 4, has no bundle: its stamp is `passes`' fifth word, 16 bytes in.
    four = listOf([4])
  try {
    const traps = (offsets: number[], moved: { [at: number]: number } = {}) =>
      assert.throws(() => mark(c, 1, offsets, [0, 0, 1], moved), WebAssembly.RuntimeError)
    traps([0, 0, at(zeros) + 1])
    // `passes` 16 bytes below 2^32: its end counted in 32 bits wraps to 8, inside the memory, and
    // rank 4's stamp to address 0 — no access past the memory would trap.
    traps([0, 0, at(four)], { [ARG.passes]: 0xfffffff0 })
    assert.deepEqual(mark(c, 2, [0, 0, at(zeros)], [0, 0, 1]), [0], 'the module still marks')
  } finally {
    for (const arena of [c, zeros, four]) arena.freed()
  }
})
