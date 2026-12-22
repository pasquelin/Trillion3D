// What the reader refuses in a head, in a page of the index, in the table and in the world actors.
import test from 'node:test'
import assert from 'node:assert/strict'
import { headWorld, sharedWorld } from './worldRootsHead.fixture.ts'
import { edited, float, refused, word, type Edit } from './worldRootsRefusals.fixture.ts'
import { readWorldRootsHead } from './worldRootsHead.ts'
import { readWorldActors, readWorldRootsHeader, readWorldRootsPage } from './worldRootsIndex.ts'
import { readWorldRoots } from './worldRootsTable.ts'

test('a head that breaks its contract is refused, its cell and its field named', () => {
  const { entries, bytesOf, header } = headWorld()
  const [first, second, rowsOnly] = entries
  // Where cell 0's records lie: its bundles, clusters, groups and nodes.
  const clusters = 64 + 56 * first.bundles,
    groups = clusters + 188 * first.clusters,
    nodes = groups + 64 * first.groups,
    pool = nodes + 128 * first.nodes
  const cases: [RegExp, Edit][] = [
    [/not a WRTC file/, (v) => v.setUint8(0, 0)],
    [/version 40/, word(4, 40)],
    [/HLOD cell 0 head names HLOD cell 1/, word(8, 1)],
    ...[12, 16, 20, 24, 28, 32].map((at): [RegExp, Edit] => [/head counts/, word(at, 7)]),
    [/objects past its pool/, word(36, 1e6)],
    [/records length/, word(40, 1)],
    [/word at 48 not zero/, word(48, 1)],
    [/word at 60 not zero/, word(60, 1)],
    [/bundle 0 is not the next range/, word(64, 1)],
    [/bundle 1 is not the next range/, word(64 + 56, 1)],
    [/root bundles do not end its head/, word(64 + 8, 1)],
    [/bundle 0 of no page/, word(64 + 12, 0)],
    [/bundles of \d+ clusters/, word(64 + 12, 1e3)],
    [/a list at 80 past the pool/, word(64 + 20, 1e6)],
    [/bundle 1 dependencies/, word(pool, first.bundles)],
    [/cluster 0 bundle/, word(clusters + 12, 1)],
    ...[20, 24, 28].map((at): [RegExp, Edit] => [/word at \d+ not zero/, word(clusters + at, 1)]),
    [/cluster 0 page/, word(clusters + 16, 4)],
    [/cluster 0 page/, word(clusters + 160, 0)],
    [/cluster 1 page/, word(clusters + 160, 1)],
    [/bundle \d is not its pages/, word(groups - 188 + 160, 1)],
    [/cluster 0 error/, float(clusters + 32, -1)],
    [/cluster 0 error/, float(clusters + 32, NaN)],
    [/cluster 0 parent error/, float(clusters + 40, -1)],
    [/cluster 0 sphere/, float(clusters + 48, NaN)],
    [/cluster 0 sphere/, float(clusters + 72, -1)],
    [/cluster 0 bounds/, float(clusters + 112, 1e9)],
    [/a list at \d+ past the pool/, word(groups + 8, 1e6)],
    [/group 0 members/, word(groups + 8, 0)],
    [/word at \d+ not zero/, word(groups + 20, 1)],
    [/group 0 error and sphere/, float(groups + 24, NaN)],
    [/culling node 0 range/, float(nodes + 8 * 13, 1e6)],
    [/culling node 0 range/, float(nodes + 8 * 12, 1.5)],
    [/culling node 0 before its parent/, float(nodes + 8 * 12, 0)],
    [/culling node 0$/, float(nodes, NaN)],
  ]
  const bytes = bytesOf(first.head)
  for (const [pattern, edit] of cases)
    assert.throws(
      () => readWorldRootsHead(edited(bytes, edit), first, header),
      refused(pattern),
      String(pattern),
    )
  // A member outside the cell: the first the pool lists after the bundles' dependencies.
  const member = pool + 4 * new DataView(bytes.buffer).getUint32(groups + 4, true)
  assert.throws(
    () => readWorldRootsHead(edited(bytes, word(member, first.clusters)), first, header),
    refused(/group 0 members/),
  )
  assert.throws(
    () => readWorldRootsHead(bytes.subarray(0, bytes.length - 4), first, header),
    refused(/head length/),
  )
  for (const entry of [second, rowsOnly]) {
    const rows = 64 + 56 * (entry.bundles - 1)
    for (const at of [0, 8, 12])
      assert.throws(
        () => readWorldRootsHead(edited(bytesOf(entry.head), word(rows + at, 9)), entry, header),
        refused(/rows bundle/),
      )
  }
  for (const [head, pattern] of [
    [{ ...first.head, bytes: first.head.bytes - 4 }, /root bundles do not end its head/],
    [{ ...rowsOnly.head, bytes: rowsOnly.head.bytes + 4 }, /head past its rows/],
  ] as const) {
    const entry = { ...(pattern.source.includes('rows') ? rowsOnly : first), head }
    const records = bytesOf({ offset: head.offset, bytes: entry.recordBytes })
    assert.throws(() => readWorldRootsHead(records, entry, header), refused(pattern))
  }
})

test('a head whose finer bundles end past the binary is refused', () => {
  const { entries, bytesOf, header } = headWorld()
  const first = entries[0],
    bytes = bytesOf(first.head),
    end = readWorldRootsHead(bytes, first, header).bundles.reduce(
      (most, bundle) => Math.max(most, bundle.offset + bundle.bytes),
      0,
    )
  const over = (length: number) => ({ ...header, payload: { ...header.payload, bytes: length } })
  assert.ok(readWorldRootsHead(bytes, first, over(end)))
  assert.throws(
    () => readWorldRootsHead(bytes, first, over(end - 1)),
    refused(/HLOD cell 0 bundles past the binary/),
  )
})

test('a page of the index that breaks its contract is refused, its field named', () => {
  const { header, bytesOf, pages } = headWorld()
  const { slot, entries } = pages.find(({ entries }) => entries.length > 1)!,
    at = 16,
    entryAt = (rank: number) => at + 192 * entries.findIndex(({ cell }) => cell === rank)
  const cases: [RegExp, Edit][] = [
    [/not a WRTI file/, (v) => v.setUint8(3, 0)],
    [/version 40/, word(4, 40)],
    [/index page kind 1/, word(8, 1)],
    [/index page length/, word(12, 99)],
    [/HLOD cell 99 of 6/, word(at, 99)],
    [/HLOD cell \d parent/, word(at + 4, 0)],
    [/HLOD cell \d parent/, word(at + 4, 6)],
    [/HLOD cell \d counts/, word(at + 16, 0)],
    [/HLOD cell \d counts/, word(at + 24, 0)],
    [/HLOD cell \d counts/, word(at + 28, 0)],
    [/HLOD cell \d counts/, word(at + 32, 0)],
    // The cell of rows alone, without its rows.
    [/HLOD cell 2 counts/, word(entryAt(2) + 36, 0)],
    // Every bundle of a cell of rows a root one: its rows' is none.
    [/HLOD cell 1 counts/, word(entryAt(1) + 28, entries.find(({ cell }) => cell === 1)!.bundles)],
    [/word at \d+ not zero/, word(at + 188, 7)],
    [/HLOD cell \d head range/, word(at + 44, 1)],
    [/HLOD cell \d records/, word(at + 48, 60)],
    [/HLOD cell \d records/, word(at + 52, 60)],
    [/HLOD cell \d head range/, word(at + 52, 0xffffffff)],
    [/HLOD cell \d bounds/, float(at + 56, 1e9)],
    [/HLOD cell \d content bounds/, float(at + 104, NaN)],
    [/HLOD cell \d past its index slot/, float(at + 56, -1e9)],
    // Cell 5 states two children that stand, both in this page.
    [/HLOD cell 5 children/, word(entryAt(5) + 184, 1)],
    [/HLOD cell \d children/, word(at + 184, 9)],
  ]
  for (const [pattern, edit] of cases)
    assert.throws(
      () => readWorldRootsPage(edited(bytesOf(slot), edit), slot, header),
      refused(pattern),
      String(pattern),
    )
  assert.throws(
    () => readWorldRootsPage(bytesOf(slot), { ...slot, cells: slot.cells + 1 }, header),
    refused(/index page over/),
  )
  for (const largest of [
    { ...header.largest, clusters: 55 },
    { ...header.largest, nodes: 30 },
  ])
    assert.throws(
      () => readWorldRootsPage(bytesOf(slot), slot, { ...header, largest }),
      refused(/HLOD cell 0 past the largest/),
    )
})

test('a page of slots reaches no farther than the slot that names it', () => {
  const { header, table } = headWorld()
  const [under] = header.slots
  // A page of one slot, the table's first.
  const page = new Uint8Array(16 + 112)
  page.set(new TextEncoder().encode('WRTI'))
  ;[41, 1, 1].forEach((value, k) => new DataView(page.buffer).setUint32(4 + 4 * k, value, true))
  page.set(table.subarray(120, 232), 16)
  const slot = { ...under, lists: 'pages' as const }
  assert.deepEqual(readWorldRootsPage(page, slot, header), { slots: [under], entries: [] })
  for (const past of [
    { ...slot, range: 1 },
    { ...slot, bounds: under.bounds.map((v, k) => (k === 3 ? v - 1 : v)) },
  ])
    assert.throws(() => readWorldRootsPage(page, past, header), refused(/index page past its slot/))
})

test('a table or world actors’ section that breaks its contract is refused, its field named', () => {
  const { table, header, bytesOf } = headWorld()
  const cases: [RegExp, Edit][] = [
    [/not a WRTB file/, (v) => v.setUint8(0, 0)],
    [/version 42/, word(4, 42)],
    [/top slots over 7 cells/, word(8, 7)],
    [/9 top slots/, word(20, 9)],
    [/a cell of 73 clusters/, word(112, 73)],
    [/world actors range/, word(68, 1)],
    [/world actors range/, word(72, 1)],
    [/index slot range/, word(124, 1)],
    [/index slot range/, word(128, 16)],
    [/index slot kind 3/, word(132, 3)],
    [/index slot loading range/, float(136, NaN)],
    [/index slot bounds/, float(144, 1e9)],
    [/index slot of no cell/, word(224, 0)],
    [/word at 76 not zero/, word(76, 1)],
    [/word at 228 not zero/, word(228, 1)],
    // A slot past those used.
    [/word at 1012 not zero/, word(1012, 1)],
  ]
  for (const [pattern, edit] of cases)
    assert.throws(
      () => readWorldRootsHeader(edited(table, edit)),
      refused(pattern),
      String(pattern),
    )
  assert.throws(() => readWorldRootsHeader(table.subarray(0, 1000)), refused(/table length/))
  const actors = bytesOf(header.actors)
  const sections: [RegExp, Edit][] = [
    [/not a WRTA file/, (v) => v.setUint8(0, 0)],
    [/3 world actors of 2/, word(8, 3)],
    [/world actors length/, word(12, 0)],
    [/a list at 24 past the pool/, word(28, 99)],
    [/a text at 16 past the pool/, word(20, 999)],
    // The first id, « west », cut to three bytes: its last word's fourth is then no zero.
    [/world actor 0 id past its end/, word(20, 3)],
    [/world actor 1 cells/, word(actors.length - 4, 6)],
  ]
  for (const [pattern, edit] of sections)
    assert.throws(() => readWorldActors(edited(actors, edit), header), refused(pattern))
})

test('a table of heads is no table of one DAG', () => {
  assert.throws(() => readWorldRoots(headWorld().table), refused(/version 41/))
  assert.throws(() => readWorldRootsHeader(sharedWorld().table), refused(/version 40/))
})
