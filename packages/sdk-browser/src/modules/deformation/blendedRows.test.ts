import test from 'node:test'
import assert from 'node:assert/strict'
import { BLEND_ITEM_WORDS, blendItemWords, ITEM_FLAGS_WORD } from '../../blend/items.ts'
import type { WebgpuBlendState } from '../../blend/state.ts'
import type { TransparentTable } from '../../blend/transparent/table.ts'
import { ROW_WORDS } from '../../visibility/types.ts'
import { PAGE_INFO } from '../../visibility/pageInfo.ts'
import { createDeformedEntries, writeDeformedEntries } from './blendedRows.ts'

const at = PAGE_INFO.at

/** Two items of the table: the first's entries 0 and 1, the second's entry 4. Span words: the
 *  page's place, its index words, its results, the vertices its own row deforms. The records are
 *  `itemWords` each: a session that draws copies lays them wider (`blendItemWords`). */
function blended(itemWords = BLEND_ITEM_WORDS) {
  const world = {},
    other = {}
  const itemInts = new Uint32Array(3 * itemWords)
  itemInts[ITEM_FLAGS_WORD] = 0x12345
  itemInts[itemWords + ITEM_FLAGS_WORD] = 0x20
  itemInts[2 * itemWords + ITEM_FLAGS_WORD] = 0x30
  const state = {
    blendGpu: [
      { pagedIndex: 0, matrix: world, vertexBase: 7 },
      { matrix: {} },
      { pagedIndex: 1, matrix: other },
    ],
    itemInts,
    table: {
      // prettier-ignore
      spans: new Uint32Array([
        100, 30, 501, 40,
        200, 0, 0, 0,
        0, 0, 0, 0,
        0, 0, 0, 0,
        300, 60, 601, 0,
      ]),
      pageOfEntry: new Int32Array([9, 10, -1, -1, 11]),
      itemRanges: new Uint32Array([0, 2, 4, 1]),
    },
  }
  return {
    table: state.table as unknown as TransparentTable,
    state: { ...state, itemWords } as unknown as Pick<
      WebgpuBlendState,
      'blendGpu' | 'itemInts' | 'itemWords'
    >,
    session: { wordOfWorld: (of: object) => (of === world ? 77 : 0) },
  }
}

test('a transparent cluster with results of its own takes a row of what its vertex stage reads', () => {
  const held = createDeformedEntries()
  const { table, state, session } = blended()
  writeDeformedEntries(held, table, state, session)
  assert.equal(held.count, 1, 'neither an empty span nor a float-pool block takes one')
  const row = held.words.subarray(0, ROW_WORDS)
  assert.equal(row[at.flags], 0x2345, "the page row's flags alone")
  assert.equal(row[at.pageOffset], 100)
  assert.equal(row[at.indexCount], 30)
  assert.equal(row[at.vertexBase], 7)
  assert.equal(row[at.selectionIndex], 9)
  assert.equal(row[at.deform], 77)
  assert.equal(row[at.deformOutput], 501)
  assert.equal(row[at.deformCount], 40)
})

test('records laid out wider for copies give each row its own item’s flags', () => {
  const wide = blendItemWords(true)
  assert.ok(wide > BLEND_ITEM_WORDS)
  const held = createDeformedEntries()
  const { table, state, session } = blended(wide)
  // The third item's entry deforms vertices of its own; a word where a record of the narrow
  // layout would hold its flags stands inside the second's.
  table.spans[4 * 4 + 3] = 12
  state.itemInts[2 * BLEND_ITEM_WORDS + ITEM_FLAGS_WORD] = 0x99
  writeDeformedEntries(held, table, state, session)
  assert.equal(held.count, 2)
  assert.equal(held.words[ROW_WORDS + at.flags], 0x30, 'its flags, read at its own record')
  assert.equal(held.words[ROW_WORDS + at.selectionIndex], 11)
})

test('rows written again name what the spans name now', () => {
  const held = createDeformedEntries()
  const { table, state, session } = blended()
  writeDeformedEntries(held, table, state, session)
  table.spans.fill(0)
  writeDeformedEntries(held, table, state, session)
  assert.equal(held.count, 0)
})

test('an item a class move retired takes no row: no pass draws it, so nothing deforms it', () => {
  const held = createDeformedEntries()
  const { table, state, session } = blended()
  state.blendGpu[0].retired = true
  writeDeformedEntries(held, table, state, session)
  assert.equal(held.count, 0, 'the one item with results of its own retired: no row')
})
