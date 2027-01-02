// A world opened on its index (`worldIndexed.ts`): its table, its index and the heads of its tops are
// read, no other head, nor its world actors till their cells are asked; a cell held reads its own,
// one request for its records, its rows and its root pages; the head whose bytes are not its
// digest's is never decoded; a hold its session's close stopped is read in the next; and what a cell
// let go brought leaves the table, the catalogue and the bytes counted.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readWorldRoots } from '../../../../sdk-core/src/manifest/worldRootsTable.ts'
import { sharedWorld } from '../../../../sdk-core/src/manifest/worldRootsHead.fixture.ts'
import { until } from '../streaming/eventually.fixture.ts'
import { rangeOf, servedWorld as world } from './worldIndexed.fixture.ts'
import { worldSelectionRoots } from './worldRecords.ts'
import type { PageSurface } from '../pages/surface.ts'

/** The bytes `ranges` ask, each once. */
function bytesOf(ranges: readonly string[]) {
  const held = new Set<number>()
  for (const range of ranges) {
    const [from, to] = range.match(/\d+/g)!.map(Number)
    for (let at = from; at <= to; at++) held.add(at)
  }
  return held.size
}

test('an open reads the table, the index and the heads of its tops, no more', async (t) => {
  const { roots, ranges, entries, slots } = await world(t)
  const tops = entries.filter(({ parent, clusters }) => parent < 0 && clusters > 0)
  const asked = [...slots, ...tops.map(({ head }) => head)]
  assert.equal(
    bytesOf(ranges),
    asked.reduce((sum, { bytes }) => sum + bytes, 0),
  )
  for (const { hlod } of roots.dag!.actors)
    assert.equal(
      roots.dag!.headIn!(hlod.cell),
      tops.some(({ cell }) => cell === hlod.cell),
    )
})

test('the cells a world actor poured are read on the first question, once', async (t) => {
  const { roots, ranges, header } = await world(t),
    before = ranges.length
  const { objects, worldActors } = readWorldRoots(sharedWorld().table)
  for (const [rank, actor] of worldActors.entries()) {
    const cells = roots.table.hlod.flatMap((_, cell) => {
      const [from, to] = objects.actorStart.subarray(cell, cell + 2)
      return objects.actors.subarray(from, to).includes(rank) ? [cell] : []
    })
    assert.ok(cells.length > 0)
    assert.deepEqual([...(await roots.pouredBy(actor))], cells)
  }
  assert.deepEqual(await roots.pouredBy('no such actor'), [])
  assert.deepEqual(ranges.slice(before), [rangeOf(header.actors)])
})

test('questions asked together share one read of the section, counted once it lands', async (t) => {
  const { roots, ranges, header } = await world(t),
    before = ranges.length,
    graph = roots.graph
  await Promise.all(['a', 'b', 'c'].map((actor) => roots.pouredBy(actor)))
  assert.deepEqual(ranges.slice(before), [rangeOf(header.actors)])
  assert.equal(roots.graph.read, graph.read + header.actors.bytes)
  assert.equal(roots.graph.standing, graph.standing + header.actors.bytes)
})

test('a section that failed is read again at the next question', async (t) => {
  const { roots, serving, header } = await world(t),
    { worldActors } = readWorldRoots(sharedWorld().table)
  serving.bin[header.actors.offset] ^= 1
  await assert.rejects(roots.pouredBy(worldActors[0]))
  serving.bin[header.actors.offset] ^= 1
  assert.ok([...(await roots.pouredBy(worldActors[0]))].length > 0)
})

test('a question whose world ends while no session reads stops waiting', async (t) => {
  const { roots, queue } = await world(t),
    ending = new AbortController()
  queue.dispose()
  const asked = roots.pouredBy('house', ending.signal)
  ending.abort()
  await assert.rejects(asked, { name: 'AbortError' })
})

test('a question asked after its world ended reads nothing', async (t) => {
  const { roots, ranges } = await world(t),
    before = ranges.length
  await assert.rejects(roots.pouredBy('house', AbortSignal.abort()), { name: 'AbortError' })
  await new Promise(setImmediate)
  assert.equal(ranges.length, before)
})

test('a cell held reads its head in one request, and its bundles are then in', async (t) => {
  const { roots, ranges, lower, queue } = await world(t)
  const before = ranges.length,
    graph = roots.graph
  const told: number[] = []
  roots.takeHeads((cell) => void told.push(cell))
  await roots.hold(lower.cell)
  assert.deepEqual(ranges.slice(before), [rangeOf(lower.head)])
  assert.deepEqual(told, [lower.cell])
  assert.deepEqual(roots.held(), roots.table.hlod[lower.cell])
  const pages = roots.dag!.pagesOf({ cell: lower.cell, layer: lower.actorLevel })
  assert.ok(pages.some((page) => page.holder !== undefined && queue.has(page.url)))
  assert.equal(roots.graph.standing, graph.standing + lower.recordBytes)
  // Let go: its bundles, its pages and its records leave.
  roots.release(lower.cell)
  assert.deepEqual(roots.held(), [])
  assert.ok(pages.every((page) => !queue.has(page.url)))
  assert.equal(roots.graph.standing, graph.standing)
  assert.equal(roots.graph.read, graph.read + lower.recordBytes, 'read stays read')
})

test('the rows of an actor asked with its hold wait for its head, and come with that one request', async (t) => {
  const { roots, ranges, lower } = await world(t)
  const before = ranges.length,
    { bundle, count } = roots.table.rows
  assert.ok(count[lower.cell] > 0, 'the stated world gives the cell rows')
  // As the partition holds an actor (`hlodHolds.ts`): its roots, then its rows, in one turn.
  const placed = roots.hold(lower.cell),
    rows = await roots.bytesOf(bundle[lower.cell])
  await placed
  assert.equal(rows.byteLength, roots.table.bundles[bundle[lower.cell]].bytes)
  assert.deepEqual(ranges.slice(before), [rangeOf(lower.head)])
})

test('a head whose bytes are not its digest’s is refused before a word of it is decoded', async (t) => {
  const { roots, serving, lower } = await world(t)
  // A measure of its records: it would decode.
  serving.bin[lower.head.offset + lower.recordBytes - 1] ^= 1
  await assert.rejects(roots.hold(lower.cell), /SHA-256/)
  assert.deepEqual(roots.held(), [])
  roots.release(lower.cell)
})

test('a cell let go while its head is on its way holds nothing once it lands', async (t) => {
  const { roots, ranges, serving, lower } = await world(t)
  let land = () => {}
  serving.hold = new Promise<void>((resolve) => (land = resolve))
  const before = ranges.length,
    placed = roots.hold(lower.cell)
  await until(() => ranges.length > before)
  roots.release(lower.cell)
  land()
  await placed
  assert.deepEqual(roots.held(), [])
  assert.deepEqual([...roots.cells()], [])
})

test('a hold its session’s close stopped is read in the next session', async (t) => {
  const { roots, queue, session, ranges, serving, lower } = await world(t)
  let land = () => {}
  serving.hold = new Promise<void>((resolve) => (land = resolve))
  const before = ranges.length,
    placed = roots.hold(lower.cell)
  await until(() => ranges.length > before)
  queue.dispose()
  serving.hold = undefined
  land()
  const next = session()
  roots.bind(next)
  await placed
  assert.deepEqual(roots.held(), roots.table.hlod[lower.cell])
  assert.ok(next.has(roots.dag!.pagesOf({ cell: lower.cell, layer: 1 })[0].url))
})

test('the roots of a world on its index are records without a page but where a head is in', async (t) => {
  const { roots, lower } = await world(t),
    surface = {} as PageSurface,
    surfaces = new Array<PageSurface>(64).fill(surface)
  const placed = () => worldSelectionRoots(roots.dag!, surfaces, 1)
  const of = (cell: number, all: ReturnType<typeof placed>) =>
    all.find(({ hlod }) => hlod.cell === cell)!
  const before = of(lower.cell, placed())
  assert.equal(before.pages.length, lower.clusters)
  assert.ok(before.pages.every(({ url }) => url === ''))
  assert.equal(before.hlod.late!.made, undefined)
  assert.deepEqual(before.localBox, lower.content)
  await roots.hold(lower.cell)
  const after = of(lower.cell, placed())
  assert.ok(after.pages.every(({ url }) => url !== ''))
  assert.equal(
    after.hlod.late!.made!.culling.nodes.length / after.hlod.late!.made!.culling.stride,
    lower.nodes,
  )
  assert.equal(before.hlod.late!.made, undefined, 'the roots of another session are theirs')
})

test('what the DAG shares between actors of one shape goes with the last head of that shape', async (t) => {
  const { roots, lower } = await world(t),
    { dag } = roots
  const shape = () => dag!.shapeOf!(lower.cell).structure
  await roots.hold(lower.cell)
  await roots.hold(lower.cell)
  const held = shape()
  roots.release(lower.cell)
  assert.equal(shape(), held, 'one hold still keeps its head')
  roots.release(lower.cell)
  await roots.hold(lower.cell)
  assert.notEqual(shape(), held, 'kept past the head: a world crossed would hold every shape met')
})
