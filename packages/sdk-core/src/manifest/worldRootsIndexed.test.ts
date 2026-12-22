// The world's table made of its index alone (`worldRootsIndexed.ts`): what the table of version 40
// says of the same world, no head read; and the index whose cells are not each there once refused.
import test from 'node:test'
import assert from 'node:assert/strict'
import { headWorld, sharedWorld } from './worldRootsHead.fixture.ts'
import { readWorldRootsHead } from './worldRootsHead.ts'
import { everyEntry, indexedWorldRoots } from './worldRootsIndexed.ts'
import { readWorldActors } from './worldRootsIndex.ts'
import { readWorldRoots } from './worldRootsTable.ts'

test('the index alone says of the chain what the table of the whole world does', () => {
  const { header, entries } = headWorld(),
    table = readWorldRoots(sharedWorld().table)
  const { chain, rows, hlod, bundles, pages } = indexedWorldRoots(
    header,
    everyEntry(header, entries),
  )
  assert.deepEqual(chain, table.chain)
  assert.deepEqual(rows.count, table.rows.count)
  // The two versions number the bundles in another order: how many each cell holds is the same.
  assert.deepEqual(
    hlod.map((held) => held.length),
    table.hlod.map((held) => held.length),
  )
  assert.equal(bundles.length, table.bundles.length)
  assert.equal(pages.count, table.pages.count)
})

test('the world actors of the index are each cell’s, as the table of the whole world lists them', () => {
  const { header, entries, bytesOf } = headWorld(),
    table = readWorldRoots(sharedWorld().table)
  const { objects, worldActors } = indexedWorldRoots(
    header,
    entries,
    readWorldActors(bytesOf(header.actors), header),
  )
  assert.ok(worldActors.length > 0)
  assert.deepEqual(worldActors, table.worldActors)
  assert.deepEqual(objects.actorStart, table.objects.actorStart)
  assert.deepEqual(objects.actors, table.objects.actors)
})

test('the world ranks the index gives a cell its bundles are those its head states', () => {
  const { header, entries, bytesOf } = headWorld(),
    { hlod, rows } = indexedWorldRoots(header, entries)
  for (const entry of entries) {
    const { roots, bundleRanks } = readWorldRootsHead(bytesOf(entry.head), entry, header)
    assert.deepEqual(
      hlod[entry.cell],
      roots.map((k) => bundleRanks[k]),
    )
    if (entry.rows > 0) assert.equal(rows.bundle[entry.cell], bundleRanks.at(-1))
  }
})

test('an index that misses a cell, or lists one twice, is refused', () => {
  const { header, entries } = headWorld()
  assert.throws(() => everyEntry(header, entries.slice(1)), { code: 'INVALID_CACHE' })
  assert.throws(() => everyEntry(header, [...entries.slice(1), entries[1]]), /listed twice/)
  const child = entries.find(({ parent, bundles }) => parent >= 0 && bundles > 0)!
  const more = entries.map((entry) =>
    entry.cell === child.parent ? { ...entry, children: entry.children + 1 } : entry,
  )
  assert.throws(() => everyEntry(header, more), /children/)
})
