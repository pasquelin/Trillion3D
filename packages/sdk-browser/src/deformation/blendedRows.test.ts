import test from 'node:test'
import assert from 'node:assert/strict'
import { BLEND_ITEM_WORDS, ITEM_FLAGS_WORD } from '../blend/items.ts'
import type { WebgpuBlendState } from '../blend/state.ts'
import { ROW_WORDS } from '../visibility/types.ts'
import { PAGE_INFO } from '../visibility/pageInfo.ts'
import { createDeformedEntries, writeDeformedEntries } from './blendedRows.ts'

const at = PAGE_INFO.at

/** Two items of the table: the first's entries 0 and 1, the second's entry 4. Span words: the
 *  page's place, its index words, its results, the vertices its own row deforms. */
function blended() {
  const world = {},
    other = {}
  const itemInts = new Uint32Array(3 * BLEND_ITEM_WORDS)
  itemInts[ITEM_FLAGS_WORD] = 0x12345
  itemInts[BLEND_ITEM_WORDS + ITEM_FLAGS_WORD] = 0x20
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
    state: state as unknown as Pick<WebgpuBlendState, 'table' | 'blendGpu' | 'itemInts'>,
    session: { wordOfWorld: (of: object) => (of === world ? 77 : 0) },
  }
}

test('a transparent cluster with results of its own takes a row of what its vertex stage reads', () => {
  const held = createDeformedEntries()
  const { state, session } = blended()
  assert.equal(writeDeformedEntries(held, state, session), true)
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

test('rows written again name what the spans name now', () => {
  const held = createDeformedEntries()
  const { state, session } = blended()
  writeDeformedEntries(held, state, session)
  state.table!.spans.fill(0)
  writeDeformedEntries(held, state, session)
  assert.equal(held.count, 0)
})

test('no row is written before the records of the items are', () => {
  const { state, session } = blended()
  const none = { ...state, itemInts: undefined as never }
  assert.equal(writeDeformedEntries(createDeformedEntries(), none, session), false)
})
