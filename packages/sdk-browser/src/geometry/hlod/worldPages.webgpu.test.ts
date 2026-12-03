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

test("a world page is installed after the bundles its bundle lists, their places read in the cook's order", async (t) => {
  installGpuGlobals()
  const { clusters, groups, culling } = worldRootsDag()
  const { manifest } = served(t, { dag: { clusters, groups, culling } })
  const { roots: hold, queue } = await opened(t, manifest)
  const dag = hold.dag!,
    surface = sourceSurface(drawSourceOf(G.triangleMesh(G.standardSurface())))
  const [{ pages }] = worldSelectionRoots(dag, [surface], 0)
  const ofBundle = (bundle: number) => pages.filter((_, rank) => dag.bundleOf[rank] === bundle)
  // Bundle 3 holds every cell's level 0 page, and lists the root bundles 0, 1 and 2.
  const children = ofBundle(3)
  const gpu = fakeDevice(),
    cache = createGpuPageCache(gpu.device, readerOf(queue), { pageBytes: 1024, slots: 6 })
  await cache.prepare()
  // The streaming's install of bundle 3's pages, its own bookkeeping another pool's (`s.cache`
  // none): the loads alone, each with its record's list.
  const s = { o: {}, loads: new Set<Promise<void>>() } as unknown as QueueState
  const installed = async () => {
    install(s, cache, { pages: children, cache, cover: false } as unknown as Started)
    await Promise.all(s.loads)
    return children.filter((page) => cache.get(pageAddress(page)))
  }
  assert.deepEqual(await installed(), [], 'none before the bundles it is installed after')
  // The roots land in their cells' order — bundles 1, 2, then 0 —, a slot each.
  for (const bundle of [1, 2, 0]) await cache.load(pageAddress(ofBundle(bundle)[0]))
  assert.deepEqual(await installed(), children)
  const starts = [0, 1, 2].map((bundle) => cache.slotWords(pageAddress(ofBundle(bundle)[0])))
  assert.deepEqual(
    dependencyWords(gpu),
    children.flatMap(() => starts),
    "each page's list: where bundles 0, 1 and 2 start in the pool, in that order",
  )
})
