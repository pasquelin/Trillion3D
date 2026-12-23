// The heads of a world's cells (`worldHeads.ts`): the pages a head brings are the bytes its table
// names, one read serving every page that lies in it; and what a head brought leaves with the last
// that keeps it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { headWorld } from '../../../../sdk-core/src/manifest/worldRootsHead.fixture.ts'
import {
  everyEntry,
  indexedWorldRoots,
} from '../../../../sdk-core/src/manifest/worldRootsIndexed.ts'
import { createWorldHeads } from './worldHeads.ts'

const URL_BIN = 'http://world/world-roots.bin'

function heads() {
  const { header, entries, bin, bytesOf } = headWorld(),
    table = indexedWorldRoots(header, everyEntry(header, entries))
  return {
    ...{ entries, table, bin, bytesOf },
    heads: createWorldHeads({ header, entries, table, url: URL_BIN }),
  }
}

test('every page of a head is the bytes its bundle says, sliced from the one read or a range of its own', () => {
  const { entries, table, bin, bytesOf, heads: all } = heads()
  let slices = 0
  for (const { cell, head, bundles } of entries) {
    if (!bundles) continue
    const pages = all.land(cell, bytesOf(head))
    const own = new Map(pages.map((page) => [page.url, page]))
    for (const page of pages) {
      const held = page.bundle && own.get(page.bundle.url)
      const at = page.range?.offset ?? held?.range?.offset ?? head.offset
      const bytes = bin.subarray(
        at + (page.bundle?.offset ?? 0),
        at + (page.bundle?.offset ?? 0) + page.bytes,
      )
      if (page.url.includes('bundle') || page.range)
        assert.equal(createHash('sha256').update(bytes).digest('hex'), page.sha256)
      if (page.bundle?.url === all.addressOf(cell)) slices++
    }
    for (const rank of table.hlod[cell]) assert.equal(all.holderOf(rank), all.addressOf(cell))
  }
  assert.ok(slices > 0)
  assert.equal(Object.keys(table.bundles).length, table.bundles.length)
})

test('a head leaves the table and the catalogue with the last that keeps it', () => {
  const { entries, table, bytesOf, heads: all } = heads(),
    { cell, head } = entries.find(({ rootBundles }) => rootBundles > 0)!
  const [one, other] = [all.keep(cell), all.keep(cell)],
    before = all.pages().length,
    brought = all.land(cell, bytesOf(head)).map(({ url }) => url)
  assert.equal(all.pages().length, before + brought.length)
  const named = new Set(entries.map((entry) => all.addressOf(entry.cell)))
  for (const page of all.pages())
    assert.equal(!!page.head, named.has(page.url), 'read in the heads’ lane, and it alone')
  assert.deepEqual(one(), [])
  assert.deepEqual(one(), [], 'let go once')
  assert.ok(all.at(cell))
  assert.deepEqual(other(), brought)
  assert.equal(all.at(cell), undefined)
  assert.equal(all.pages().length, before)
  assert.equal(Object.keys(table.bundles).length, 0)
})
