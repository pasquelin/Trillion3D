import test from 'node:test'
import assert from 'node:assert/strict'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { drawnTriangles } from '../../../../sdk-core/src/world/geometry/drawn.ts'
import { cutRuntimePrimitive } from '../runtime/runtimePrimitive.ts'
import { packDrawn } from '../runtime/runtimePack.ts'
import { createPageStreamer } from './pageStreamer.ts'
import { createPageCache } from './pageCache.ts'
import { sha256Hex } from './sha256Hex.ts'
import { served, standServed } from './served.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import '../../wasm/sdkWasm.fixture.ts'

/** Runs `body` with every way a page could leave memory refused: no `Blob`, no object URL, no
 *  `fetch`. */
async function withoutTransport<T>(body: () => Promise<T>) {
  const saved = { Blob: globalThis.Blob, url: URL.createObjectURL, fetch: globalThis.fetch }
  const refuse = (): never => {
    throw new Error('a page left memory')
  }
  URL.createObjectURL = refuse
  globalThis.fetch = refuse
  globalThis.Blob = class {
    constructor() {
      refuse()
    }
  } as unknown as typeof Blob
  try {
    return await body()
  } finally {
    Object.assign(globalThis, { Blob: saved.Blob, fetch: saved.fetch })
    URL.createObjectURL = saved.url
  }
}

test('a run-time cut is read in the one buffer it was cut in: no Blob, URL or fetch', () =>
  withoutTransport(async () => {
    const drawn = drawnTriangles(geometry.sphere(1, 64, 32), 'triangles')!
    const { primitive, urls } = await cutRuntimePrimitive(packDrawn(drawn, false, false), drawn)
    assert.ok(primitive.pages.length > 4, `${primitive.pages.length} pages`)
    const pages = primitive.pages.flatMap((page) => [page, page.geometry!])
    const streamer = createPageStreamer(pages, '', { cache: createPageCache() })
    const buffers = new Set<ArrayBufferLike>()
    for (const page of pages) {
      const bytes = (await streamer.readBytes(page.url, streamer.signal)) as Uint8Array<ArrayBuffer>
      buffers.add(bytes.buffer)
      assert.equal(bytes.byteLength, page.bytes)
      assert.equal(await sha256Hex(bytes), page.sha256, 'the bytes the cut digested')
    }
    assert.equal(buffers.size, 1, 'every page is a view on the one buffer its cut answered')
    served.release(urls)
    await assert.rejects(served.read(pages[0].url), /HELD_PAGE_RELEASED/)
    assert.equal(served.holds(pages[0].url), true, 'released, the address is still never fetched')
  }))

test('while a session on a fixed time step is open, a read served from memory is handed out in the turn that asks it; on the CPU clock, a slice at a time (#1598)', async () => {
  const urls: string[] = []
  const { url } = served.page(new Uint8Array(8), '', urls)
  /** The tasks that ran while ten reads were served, each read followed by 1 ms of work. */
  const tasksOverTenReads = async () => {
    let tasks = 0,
      reading = true
    const tick = () => {
      tasks++
      if (reading) setImmediate(tick)
    }
    setImmediate(tick)
    for (let i = 0; i < 10; i++) {
      await served.read(url)
      for (const end = performance.now() + 1; performance.now() < end;);
    }
    reading = false
    return tasks
  }
  const session = new AbortController()
  standServed(session.signal)
  assert.equal(await tasksOverTenReads(), 0, 'no read waits a task for the CPU clock')
  session.abort()
  assert.ok((await tasksOverTenReads()) >= 2, 'closed, the reads go back to their slices')
  served.release(urls)
})

test('bytes served for an owner are let go once the owner is collected, never before', async () => {
  const kept: string[] = [],
    owner = { manifest: 'held' }
  served.page(new Uint8Array([1, 2, 3]), 'digest', kept)
  served.releaseWith(owner, kept)
  const left: string[] = []
  served.page(new Uint8Array([4]), 'digest', left)
  ;(() => served.releaseWith({ manifest: 'gone' }, left))()
  const gone = async () =>
    served.read(left[0]).then(
      () => false,
      () => true,
    )
  let released = false
  for (let turn = 0; turn < 30 && !(released = await gone()); turn++)
    await collectUntil(() => false, 1, 20)
  assert.ok(released, 'its manifest gone, its voxel bundles go too')
  assert.deepEqual([...(await served.read(kept[0]))], [1, 2, 3], 'held while its owner lives')
  assert.ok(owner.manifest)
})

// Mutant: every `held:` address taken for a page, red on a folder's: its page would be read as a
// run-time page, its range lost, where the loader reads it from its folder.
test('a page in a folder held in memory is no run-time page: it is read as a file, by its range', () => {
  const urls: string[] = []
  const { url } = served.page(new Uint8Array([1]), 'digest', urls)
  assert.equal(served.holds(url), true)
  assert.equal(served.holds('held://3/native/objects/a.bin'), false)
  served.release(urls)
})
