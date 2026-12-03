// The frame's table packing (`tableBlocks.ts`) fills a list of free quarters again only once it is
// emptied, from its first slot: its storage is the three quarters it holds at most, however many
// tables of its side the frame takes, and the origins are those of the packing by quarters. Red at
// the base, where each fill wrote past the last, a list's storage growing to three quarters of the
// takes of its side within a frame.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PAGED_SHADOW_LEVEL0_PAGES,
  PAGED_SHADOW_MIPS,
} from '../../../lighting/shadows/pagedShadow/constants.ts'
import { PagedShadowTableBlocks } from './tableBlocks.ts'

/** The lists of free quarters `blocks` holds, by finest mip. */
const freeOf = (blocks: PagedShadowTableBlocks) => (blocks as unknown as { free: number[][] }).free

test('a list of free quarters is filled again from its start once emptied: its storage is the three quarters it holds, whatever a frame takes', () => {
  const blocks = new PagedShadowTableBlocks().reset()
  const origins: number[] = []
  for (let k = 0; k < 400; k++) origins.push(blocks.take(PAGED_SHADOW_MIPS - 1))
  assert.deepEqual(
    freeOf(blocks).map((list) => list.length <= 3),
    Array.from({ length: PAGED_SHADOW_MIPS }, () => true),
    `the lists' storage, by mip: ${freeOf(blocks).map((list) => list.length)}`,
  )
  assert.equal(new Set(origins).size, origins.length, 'every table its own place')
  assert.equal(blocks.blocks, 1, 'the one-entry tables of one block')
})

test('the tables of a side are the four quarters of a table of twice it, in turn, then the next', () => {
  const blocks = new PagedShadowTableBlocks().reset()
  const side = PAGED_SHADOW_LEVEL0_PAGES >> 1,
    rows = (3 * side) / 2
  const quarters = [0, side, rows << 16, side | (rows << 16)]
  assert.deepEqual(
    Array.from({ length: 4 }, () => blocks.take(1)),
    quarters,
  )
  const next = blocks.take(1)
  assert.equal(blocks.blocks, 2, 'a second block once the first one’s quarters are taken')
  assert.deepEqual(
    Array.from({ length: 3 }, () => blocks.take(1)),
    quarters.slice(1).map((quarter) => quarter + next),
  )
  blocks.reset()
  assert.equal(blocks.take(1), 0, 'a frame packs from the first block again')
})
