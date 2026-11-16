// The page table's addressing and entries, as the page access layout sets
// them out: 128 pages a side at mip 0, the coarser mips packed
// in the 64 rows under it, single-page maps in the first 128×128 block, full maps a 128×192 table
// each; an entry holds its pool page in 10+10 bits and its flags in bits 30-31.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PAGED_SHADOW_LEVEL0_PAGES,
  PAGED_SHADOW_MIPS,
  PAGED_SHADOW_PAGE_TEXELS,
  PAGED_SHADOW_PAGE_TABLE_BLOCK_HEIGHT,
  PAGED_SHADOW_LEVEL0_TEXELS,
} from './constants.ts'

test('the page and table sizes, and where single-page maps end', () => {
  assert.equal(PAGED_SHADOW_PAGE_TEXELS, 128)
  assert.equal(PAGED_SHADOW_LEVEL0_PAGES, 128)
  assert.equal(PAGED_SHADOW_MIPS, 8)
  assert.equal(PAGED_SHADOW_LEVEL0_TEXELS, 16384)
  assert.equal(PAGED_SHADOW_PAGE_TABLE_BLOCK_HEIGHT, 192)
})
