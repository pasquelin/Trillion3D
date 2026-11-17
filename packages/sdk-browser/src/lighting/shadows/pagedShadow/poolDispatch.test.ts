// The pool-wide passes — the page management's (`run`) — dispatch a group per run of pool pages in
// one row, never in rows: their bound under one dimension's groups comes from the largest pool a
// page table entry can address, read from the packing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { groupWidth } from '../../../gpu/dispatch/grid.ts'
import {
  PAGED_SHADOW_ENTRY_COARSER_SHIFT,
  PAGED_SHADOW_GROUP_WIDTH,
  PAGED_SHADOW_PAGE_TEXELS,
  PAGED_SHADOW_TABLE_ROW_WIDTH,
} from './constants.ts'
import { PAGED_SHADOW_PAGE_ADDRESS_WGSL } from './pageTableWgsl.ts'
import { pagedShadowLayout } from './layout.ts'

test('the largest pool an entry addresses fits one row of every pool-wide dispatch', () => {
  // An entry holds a page's column in the low bits, its row from `rowShift` up to the fallback's
  // levels (`pagedShadowPackTableEntry`, `pagedShadowPackFallbackEntry`).
  const rowShift = Number(
    /physicalAddress\.y<<(\d+)u/.exec(PAGED_SHADOW_PAGE_ADDRESS_WGSL.text)![1],
  )
  const rows = 2 ** (PAGED_SHADOW_ENTRY_COARSER_SHIFT - rowShift),
    perRow = PAGED_SHADOW_TABLE_ROW_WIDTH / PAGED_SHADOW_PAGE_TEXELS
  assert.ok(perRow <= 2 ** rowShift, 'a row of pages within its column bits')
  const { poolPages } = pagedShadowLayout({
    coverMode: 'suns',
    fullMapCapacity: 63,
    poolPages: rows * perRow,
  })
  assert.equal(poolPages, 2 ** 17)
  assert.ok(
    ceilDiv(poolPages, PAGED_SHADOW_GROUP_WIDTH) <= groupWidth(),
    `${PAGED_SHADOW_GROUP_WIDTH} pages a group`,
  )
})
