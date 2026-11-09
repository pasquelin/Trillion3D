/**
 * THE CUT STORE: what a run-time cut or assembly made, kept under the digest of what it was made
 * of, so that triangles unchanged since the last opening — a terrain reopened — are not cut again.
 *
 * It is asked where the cut runs — the page worker, where one lives (`../work/task.ts`) — so that
 * neither the bytes it reads nor the copy it writes cost the main thread. In a browser it is the
 * origin's IndexedDB (`cutStoreIndexedDb.ts`); a thread without one keeps nothing, and a test
 * hands its own (`cutStore.fixture.ts`).
 */
import {
  PAGE_TASK_PROTOCOL,
  type PageCutPayload,
} from '../../../../sdk-core/src/page/taskContracts.ts'
import { sha256Hex } from '../streaming/sha256Hex.ts'
import { sdkWasmIdentity } from '../../wasm/sdkWasm.ts'
import { indexedDbCutStore } from './cutStoreIndexedDb.ts'

/** Where cuts are kept, by key. */
export interface CutStore {
  /** What is kept under `key`, unread: the caller checks it reads as a cut. */
  get(key: string): Promise<unknown>
  /** Keeps `cut` under `key`. Resolves once the store holds its own copy — the caller may then
   *  transfer the buffers — not once the copy is written. */
  put(key: string, cut: PageCutPayload): Promise<void>
}

let chosen: CutStore | null | undefined

/** The stores of cuts. */
export const cutStores = {
  /** This thread's: the origin's IndexedDB where the thread has one, opened at the first ask;
   *  none elsewhere. */
  thread(): CutStore | null {
    chosen ??= typeof indexedDB === 'undefined' ? null : indexedDbCutStore()
    return chosen
  },
}

/** The key a cut is kept under: the answer's layout (`PAGE_TASK_PROTOCOL`), the module that cut it,
 *  the task, and what it was made of: a change to any of them is another key, never a stale cut. */
const keyOf = async (op: string, source: ArrayBuffer) =>
  `${PAGE_TASK_PROTOCOL}/${await sdkWasmIdentity()}/${op}/${await sha256Hex(source)}`

/** True when `bytes` still hash to `digest`. */
const holds = async (bytes: ArrayBufferView<ArrayBuffer>, digest: unknown) =>
  (await sha256Hex(bytes)) === digest

/** True when `value` reads as a cut whose every page still matches its digests: a kept entry is
 *  checked as a page read over the network is, off the main thread. */
async function readsAsCut(value: unknown): Promise<boolean> {
  const cut = value as Partial<PageCutPayload> | undefined
  if (!Array.isArray(cut?.pages) || !Array.isArray(cut.groups) || !cut.culling) return false
  const checks = cut.pages.flatMap((page) =>
    page?.index instanceof Uint32Array && page.geometry instanceof Uint8Array
      ? [holds(page.index, page.indexSha256), holds(page.geometry, page.geometrySha256)]
      : [Promise.resolve(false)],
  )
  return (await Promise.all(checks)).every(Boolean)
}

/**
 * The cut `op` makes of `source`: the one `store` kept under the same key when it reads, else
 * `make`'s, handed to `store`. A store that fails keeps nothing, and so does a thread that takes
 * no digest (no `crypto.subtle` off a secure origin): the cut never depends on either. No store,
 * no digest is taken.
 */
export async function keptOrMade(
  op: string,
  source: ArrayBuffer,
  make: () => Promise<PageCutPayload>,
  store: CutStore | null,
): Promise<PageCutPayload> {
  const key = store && (await keyOf(op, source).catch(() => null))
  if (!store || !key) return make()
  const kept = await store.get(key).catch(() => undefined)
  if (kept !== undefined && (await readsAsCut(kept))) return kept as PageCutPayload
  const cut = await make()
  await store.put(key, cut).catch(() => {})
  return cut
}
