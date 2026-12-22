// A world the compiler writes one head a cell reads back cell for cell as the same world written as
// one DAG, cut by cell: each head read alone, checked by its own digest; and a head, a page of the
// index or a table that breaks its contract is refused, its field named.
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf } from '../../../math/src/sequence/lists.ts'
import { createHash } from 'node:crypto'
import { headWorld, sharedWorld } from './worldRootsHead.fixture.ts'
import { CHAIN_ACTOR } from './worldRoots.ts'
import { cutWorldRoots, type WorldRootsCell } from './worldRootsCell.ts'
import { readWorldRootsHead } from './worldRootsHead.ts'
import { readWorldActors, standingChildren } from './worldRootsIndex.ts'
import { readWorldRoots } from './worldRootsTable.ts'

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

/** `cell` without where it lies: its bundles by their bytes in `bin`, no rank of the world's
 *  bundles, and its nodes apart. */
function contentOf({ bundles, bundleRanks, nodes: _, ...cell }: WorldRootsCell, bin: Uint8Array) {
  assert.equal(bundleRanks.length, bundles.length)
  return {
    ...cell,
    bundles: bundles.map(({ offset, ...bundle }) => ({
      ...bundle,
      held: [...bin.subarray(offset, offset + bundle.bytes)],
    })),
  }
}

/** The leaves of a cell's nodes, by the clusters each names, and its root's box and errors. */
function boundsOf(nodes: Float64Array) {
  const all = Array.from({ length: nodes.length / 16 }, (_, k) => [
    ...nodes.subarray(16 * k, 16 * k + 16),
  ])
  const leaves = all.filter((node) => node[13] === 0).sort((a, b) => a[14] - b[14])
  return { leaves, root: all[0] && [...all[0].slice(0, 6), ...all[0].slice(10, 12)] }
}

test('a world written one head a cell holds, cell for cell, what its one DAG is cut into', () => {
  const shared = sharedWorld(),
    table = readWorldRoots(shared.table),
    cells = cutWorldRoots(table, shared.dag)
  const { bin, header, entries, bytesOf } = headWorld()
  assert.deepEqual([header.cells, entries.length], [cells.count, cells.count])
  let [clusters, bundles, several] = [0, 0, 0]
  for (const [rank, entry] of entries.entries()) {
    const cell = readWorldRootsHead(bytesOf(entry.head), entry, header),
      stated = cells.at(rank)
    assert.deepEqual(contentOf(cell, bin), contentOf(stated, shared.bin), `cell ${rank}`)
    // The world's bundles are counted cell after cell.
    assert.deepEqual(
      [...cell.bundleRanks],
      cell.bundles.map((_, k) => bundles + k),
    )
    clusters += cell.clusters.count
    bundles += cell.bundles.length
    // A cell of several runs has a tree over them that each side builds its own way: the leaves and
    // what the root bounds are the same; a cell of one run has the same nodes.
    assert.deepEqual(boundsOf(cell.nodes), boundsOf(stated.nodes), `cell ${rank} bounds`)
    if (new Set(everyMaterial(cell)).size > 1) several++
    else assert.deepEqual(cell.nodes, stated.nodes, `cell ${rank} nodes`)
  }
  assert.deepEqual([clusters, bundles], [header.clusters, table.bundles.length])
  assert.equal(several, 1, 'a cell of two actors is among them')
})

/** The actor each cluster of `cell` wears the material of. */
const everyMaterial = ({ clusters }: WorldRootsCell) =>
  Array.from({ length: clusters.count }, (_, k) => clusters.words[12 * k + 2])

test('the index states each cell as the table did, and its world actors', () => {
  const { chain, rows, worldActors, objects } = readWorldRoots(sharedWorld().table)
  const { header, entries, bytesOf } = headWorld()
  for (const [cell, entry] of entries.entries()) {
    const actor =
      entry.bundles > 0 ? CHAIN_ACTOR.built | (entry.warmup ? CHAIN_ACTOR.warmup : 0) : 0
    assert.deepEqual(
      [entry.parent, entry.level, entry.actorLevel, entry.grid, entry.rung, actor, entry.rows],
      [
        ...[chain.parent[cell], chain.level[cell], chain.actorLevel[cell], chain.grid[cell]],
        ...[chain.rung[cell], chain.actor[cell], rows.count[cell]],
      ],
    )
    assert.deepEqual(entry.bounds, chain.bounds.slice(6 * cell, 6 * cell + 6))
    assert.deepEqual(entry.content, chain.content.slice(6 * cell, 6 * cell + 6))
  }
  const actors = readWorldActors(bytesOf(header.actors), header)
  assert.deepEqual(
    actors.map(({ id }) => id),
    worldActors,
  )
  const holding = (actor: number) =>
    entries.flatMap((_, cell) =>
      objects.actors
        .subarray(objects.actorStart[cell], objects.actorStart[cell + 1])
        .includes(actor)
        ? [cell]
        : [],
    )
  assert.deepEqual(
    actors.map(({ cells }) => [...cells]),
    worldActors.map((_, actor) => holding(actor)),
  )
})

test('every range is checked by its digest, and a head’s records decode without its pages', () => {
  const { bin, header, slots, entries, bytesOf } = headWorld()
  assert.deepEqual([header.payload.bytes, header.payload.sha256], [bin.byteLength, sha256(bin)])
  for (const range of [header.actors, ...slots, ...entries.map(({ head }) => head)])
    assert.equal(sha256(bytesOf(range)), range.sha256)
  for (const entry of entries) {
    const read = (bytes: number) =>
      readWorldRootsHead(bytesOf({ offset: entry.head.offset, bytes }), entry, header)
    assert.deepEqual(read(entry.recordBytes), read(entry.head.bytes))
  }
})

test('a cell says how many standing children it waits for, so that a late page is missed', () => {
  const { header, entries } = headWorld()
  const missing = (read: typeof entries) => {
    const standing = standingChildren(read)
    return entries.map(({ cell, children }) => children - (standing.get(cell) ?? 0))
  }
  // Cells 0 and 1 stand in cell 4, cells 2 and 4 in cell 5; cell 3 has no actor.
  assert.deepEqual(
    entries.map(({ children }) => children),
    [0, 0, 0, 0, 2, 2],
  )
  assert.deepEqual(missing(entries), [0, 0, 0, 0, 0, 0])
  assert.deepEqual(missing(entries.slice(1)), [0, 0, 0, 0, 1, 0], 'the page of cell 0 late')
  // An actor of no cluster stands by its rows; one of neither is waited for by none.
  assert.deepEqual(missing(entries.filter(({ cell }) => cell !== 2)), [0, 0, 0, 0, 0, 1])
  assert.deepEqual(missing(entries.filter(({ cell }) => cell !== 3)), [0, 0, 0, 0, 0, 0])
  assert.deepEqual(header.largest, {
    clusters: maxOf(entries.map(({ clusters }) => clusters)),
    nodes: maxOf(entries.map(({ nodes }) => nodes)),
  })
})

test('a slot reaches as far as each actor under it may be drawn', () => {
  const { pages, entries } = headWorld()
  // The stated world's grid `g` loads within 256 · 2^g metres.
  const range = ({ grid }: { grid: number }) => 256 * 2 ** grid
  for (const { slot, entries: listed } of pages)
    for (const entry of listed) {
      // Within its own cell's range, and past it, standing in its place, within its parent's.
      const up = entry.bundles > 0 && entry.parent >= 0 ? [entries[entry.parent]] : []
      for (const cell of [entry, ...up]) {
        assert.ok(slot.range >= range(cell), `cell ${entry.cell} within ${range(cell)} m`)
        for (let k = 0; k < 3; k++)
          assert.ok(slot.bounds[k] <= cell.bounds[k] && slot.bounds[3 + k] >= cell.bounds[3 + k])
      }
      // An actor always loaded is needed everywhere.
      if (entry.bundles > 0 && entry.parent < 0) assert.equal(slot.range, Infinity)
    }
})
