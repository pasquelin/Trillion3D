import { MAIN_THREAD_FRAME_MS } from '../../session/engine/common.ts'
import { cpuNow } from '../../diagnostic/time/stopwatch.ts'
import { createFrameBudget } from '../integration/frameBudget.ts'
import { createServedTurns } from './servedTurns.ts'
import { heldFolders } from './heldFolders.ts'

/** The scheme of an address served from memory: no network, no `Blob`, no `fetch` reads it. */
const SCHEME = 'held:'
const held = new Map<string, Uint8Array>()
let serial = 0
/** The addresses served for an owner, let go once it is collected (`releaseWith`). */
const owned = new FinalizationRegistry<readonly string[]>((urls) => served.release(urls))
/** The sessions on a fixed time step open on this thread (`standServed`). */
let standing = 0
/** One clock for every read served on this thread, whichever session asks (`createServedTurns`):
 *  the CPU's, or one that stands while a session on a fixed time step is open. */
const turn = createServedTurns(
  createFrameBudget(MAIN_THREAD_FRAME_MS, { now: () => (standing ? 0 : cpuNow()) }),
)

/** A session on a fixed time step (`WorldOptions.fixedTimeStep`) opened on this thread until
 *  `signal` aborts: every read served meanwhile is handed out in the turn that asks it, so a frame
 *  sees the same pages whatever the machine's speed, as the session's own frame budget stands
 *  (`sessionFrameBudget`, #1598). */
export function standServed(signal: AbortSignal) {
  if (signal.aborted) return
  standing++
  signal.addEventListener('abort', () => standing--, { once: true })
}

/**
 * THE BYTES SERVED FROM MEMORY: the pages made at run time — a run-time cut's
 * (`../runtime/runtimePrimitive.ts`), a voxel level's bundle (`../cluster/voxelLevels.ts`) — kept
 * where they were made, a view each on the buffer their worker transferred, at a `held:` address
 * of its own that no `Blob` wraps and no network serves. The page streamer reads them there
 * (`read`, `fetch.ts`): neither copied nor checked, since they never travelled. An address is
 * never given twice; released, it serves nothing more.
 */
export const served = {
  /** Holds `bytes` at an address of its own, which `urls` keeps for `release`: the address, the
   *  digest a page records and its size. */
  page(bytes: ArrayBuffer | ArrayBufferView<ArrayBuffer>, sha256: string, urls: string[]) {
    const view = ArrayBuffer.isView(bytes)
      ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      : new Uint8Array(bytes)
    const url = `${SCHEME}${++serial}`
    held.set(url, view)
    urls.push(url)
    return { url, sha256, bytes: view.byteLength }
  },
  /** The addresses `page` gave, let go: none serves its bytes again. */
  release(urls: readonly string[]) {
    for (const url of urls) held.delete(url)
  },
  /** The addresses `page` gave, let go once `owner` is collected: bytes that serve what an object
   *  names — a manifest's voxel levels — for as long as it lives, and no longer. */
  releaseWith(owner: object, urls: readonly string[]) {
    if (urls.length) owned.register(owner, urls)
  },
  /** Whether `url` is an address `page` gave, released or not: a file of a folder held in memory
   *  (`heldFolders.ts`), under the same scheme, is read as a file, by the loader. */
  holds: (url: string) => url.startsWith(SCHEME) && !heldFolders.holds(url),
  /** Resolves once a slice of the main thread admits one more piece of work on bytes already in
   *  memory (`createServedTurns`, `MAIN_THREAD_FRAME_MS`): a read below, or a world's fresh read of
   *  a mesh's triangles (`../../session/world/cutContent.ts`), on the same clock. */
  turn: () => turn(),
  /**
   * The bytes held at `url` — a fragment names a place in them, not other bytes —, handed out in
   * a slice of the main thread (`createServedTurns`, `MAIN_THREAD_FRAME_MS`), so a cut of
   * thousands of pages read one after the other spreads over the tasks its readers' work needs.
   */
  async read(url: string, signal?: AbortSignal) {
    await turn()
    signal?.throwIfAborted()
    const hash = url.indexOf('#')
    const bytes = held.get(hash < 0 ? url : url.slice(0, hash))
    if (!bytes) throw new Error(`HELD_PAGE_RELEASED: ${url}`)
    return bytes
  },
}
