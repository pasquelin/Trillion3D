// A world opened on its index (`worldIndexed.ts`): its table, its index and the heads of its tops are
// read, no other head; a cell held reads its own, one request for its records, its rows and its root
// pages; the head whose bytes are not its digest's is never decoded; a hold its session's close
// stopped is read in the next; and what a cell let go brought leaves the table, the catalogue and
// the bytes counted.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { headWorld } from '../../../../sdk-core/src/manifest/worldRootsHead.fixture.ts'
import type { ClusterManifest } from '../../../../sdk-core/src/contracts/geometry.ts'
import type { WorldRootsRange } from '../../../../sdk-core/src/manifest/worldRootsIndex.ts'
import { createPageCache } from '../streaming/pageCache.ts'
import { createPageStreamer } from '../streaming/pageStreamer.ts'
import { until } from '../streaming/eventually.fixture.ts'
import { openWorldRoots } from './worldRoots.ts'
import { worldSelectionRoots } from './worldRecords.ts'
import type { PageSurface } from '../pages/surface.ts'

const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const rangeOf = ({ offset, bytes }: Pick<WorldRootsRange, 'offset' | 'bytes'>) =>
  `bytes=${offset}-${offset + bytes - 1}`

/** The stated world served, the ranges asked of its binary, which `hold` may delay. */
async function world(t: TestContext) {
  const { table, bin, entries, slots, header } = headWorld(),
    ranges: string[] = [],
    serving = { bin: bin.slice(), hold: undefined as Promise<void> | undefined }
  t.mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    if (String(input).endsWith('.table')) return new Response(table.slice())
    const range = new Headers(init?.headers).get('Range')!
    ranges.push(range)
    await serving.hold
    const [from, to] = range.match(/\d+/g)!.map(Number)
    return new Response(serving.bin.slice(from, to + 1), { status: 206 })
  })
  const manifest = {
    files: { 'world-roots.table': { bytes: table.byteLength, sha256: sha(table) } },
  } as unknown as ClusterManifest
  const session = () => {
    const queue = createPageStreamer([], 'http://world/', {
      cache: createPageCache(),
      numRetries: () => 0,
    })
    t.after(() => queue.dispose())
    return queue
  }
  const queue = session(),
    roots = (await openWorldRoots(manifest, 'http://world/', queue))!
  const lower =
    entries.find(({ parent, rootBundles, rows }) => parent >= 0 && rootBundles > 0 && rows > 0) ??
    entries.find(({ parent, rootBundles }) => parent >= 0 && rootBundles > 0)!
  return { roots, queue, session, ranges, serving, entries, slots, header, lower }
}

/** The bytes `ranges` ask, each once. */
function bytesOf(ranges: readonly string[]) {
  const held = new Set<number>()
  for (const range of ranges) {
    const [from, to] = range.match(/\d+/g)!.map(Number)
    for (let at = from; at <= to; at++) held.add(at)
  }
  return held.size
}

test('an open reads the table, the index, the world actors and the heads of its tops, no other', async (t) => {
  const { roots, ranges, entries, slots, header } = await world(t)
  const tops = entries.filter(({ parent, clusters }) => parent < 0 && clusters > 0)
  const asked = [...slots, header.actors, ...tops.map(({ head }) => head)]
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
