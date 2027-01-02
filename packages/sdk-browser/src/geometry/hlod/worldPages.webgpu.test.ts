// Every world page of the cooked fixture, read at its address, lands in a GPU page slot
// whole: a geometry page, decoded in place by the shaders as any page — and, as a primitive's,
// after the bundles its own bundle lists, whose places its install reads in the cook's order.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { writtenBytes } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { createGpuPageCache } from '../pages/pool/pages.ts'
import { worldPage, worldRootsDag } from './worldRootsPages.fixture.ts'
import { opened, served } from './worldRoots.fixture.ts'
import { geometryPageAddress } from '../../../../sdk-core/src/page/contracts.ts'
import { alignUp } from '../../../../math/src/scalar/integers.ts'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { sourceSurface } from '../pages/surface.ts'
import { drawSourceOf } from '../selection/drawSource.ts'
import { worldSelectionRoots } from './worldRecords.ts'
import { pageAddress } from '../rows/page/pageSlots.ts'
import { install } from '../residency/queueInstalls.ts'
import type { QueueState, Started } from '../residency/queueState.ts'
import { dependencyWords } from '../pages/install/installer.fixture.ts'
import type { PageQueue } from '../streaming/types.ts'

/** What a pool reads its pages from: `queue`, the session's. */
const readerOf = (queue: Pick<PageQueue, 'readBytes' | 'signal'>) => ({
  read: (key: string, signal?: AbortSignal) => queue.readBytes(key, signal ?? queue.signal),
})

test('every page lands in a WebGPU page slot as cooked', async (t) => {
  installGpuGlobals()
  const { manifest, table } = served(t)
  const { queue } = await opened(t, manifest)
  const source = readerOf(queue)
  assert.equal(table.pages.count, 6)
  for (let at = 0; at < table.pages.count; at++) {
    const { bundle, offset, bytes } = table.pages.at(at)
    const address = geometryPageAddress(
        'http://world/world-roots.bin',
        table.bundles[bundle].offset + offset,
      ),
      cooked = worldPage(at).bytes, // the fixture's page `at` is the triangle at x = at
      pageBytes = alignUp(bytes, 4)
    const gpu = fakeDevice({ limits: { maxBufferSize: 1024 } }),
      cache = createGpuPageCache(gpu.device, source, { pageBytes, slots: 1 }),
      resident = await cache.load(address)
    assert.equal(resident.bytes, bytes, `page ${at}: its bytes in the slot`)
    // The page on disk goes to the install pass's staging whole; the pass transcodes it into its slot.
    const staging = gpu.writes.find(
      ({ buffer }) => buffer.label === 'Trillion3D page install staging',
    )
    assert.ok(staging, `page ${at}: staged`)
    assert.deepEqual(
      [...writtenBytes(staging).subarray(0, bytes)],
      [...cooked],
      `page ${at}: the cook's page`,
    )
  }
})

test("a world page is installed after the bundle its bundle lists, its own cell's", async (t) => {
  installGpuGlobals()
  const { clusters, groups, culling } = worldRootsDag()
  const { manifest } = served(t, { dag: { clusters, groups, culling } })
  const { roots: hold, queue } = await opened(t, manifest)
  const dag = hold.dag!,
    surface = sourceSurface(drawSourceOf(G.triangleMesh(G.standardSurface())))
  const pages = worldSelectionRoots(dag, [surface], 0).flatMap((root) => root.pages)
  const ofLevel = (level: number) => pages.filter((page) => page.level === level)
  // Each cell's level 0 page, whose bundle lists the one of the cell's root.
  const children = ofLevel(0),
    roots = ofLevel(1)
  const gpu = fakeDevice(),
    cache = createGpuPageCache(gpu.device, readerOf(queue), { pageBytes: 1024, slots: 6 })
  await cache.prepare()
  // The streaming's install of those pages, its own bookkeeping another pool's (`s.cache`
  // none): the loads alone, each with its record's list.
  const s = { o: {}, loads: new Set<Promise<void>>() } as unknown as QueueState
  const installed = async () => {
    install(s, cache, { pages: children, cache, cover: false } as unknown as Started)
    await Promise.all(s.loads)
    return children.filter((page) => cache.get(pageAddress(page)))
  }
  assert.deepEqual(await installed(), [], 'none before the bundles it is installed after')
  // The roots land last cell first, a slot each.
  for (const root of [...roots].reverse()) await cache.load(pageAddress(root))
  assert.deepEqual(await installed(), children)
  assert.deepEqual(
    dependencyWords(gpu),
    roots.map((root) => cache.slotWords(pageAddress(root))),
    "each page's list: where its own cell's root page starts in the pool",
  )
})
