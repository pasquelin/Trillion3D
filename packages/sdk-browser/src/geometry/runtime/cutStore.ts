/**
 * THE CUT STORE: what a run-time cut or assembly made, kept under the digest of what it was made
 * of, so that triangles unchanged since the last opening — a terrain reopened — are not cut again.
 *
 * It is asked where the cut runs — the page worker, where one lives (`../work/task.ts`) — so that
 * neither the bytes it reads nor the copy it writes cost the main thread. In a browser it is the
 * origin's IndexedDB (`cutStoreIndexedDb.ts`); a thread without one keeps nothing, and a test
 * hands its own (`cutStore.fixture.ts`). A cut of geometry rewritten as it is drawn — a dynamic
 * one's, cut again each time its corners outgrow its pages — asks no store (`PageTaskRequest.transient`).
 */
import {
  PAGE_TASK_PROTOCOL,
  type PageCutPayload,
} from '../../../../sdk-core/src/page/taskContracts.ts'
import { sha256Hex } from '../streaming/sha256Hex.ts'
import { sdkWasmIdentity } from '../../wasm/sdkWasm.ts'
import { entryDigest } from './cutDigest.ts'
import { indexedDbCutStore } from './cutStoreIndexedDb.ts'

/**
 * The version of what shapes a kept cut beside the module that cuts it (`sdkWasmIdentity`) and the
 * answer's layout (`PAGE_TASK_PROTOCOL`): the JavaScript that reads the module's answer into pages
 * (`readCut`, `readPages`), builds the tree rays walk (`rayTracingTreeOf`, a deforming
 * mesh's too) with its triangles' digest (`RayTracingTree.digest`), the flat faces (`flatFacesOf`) and an assembly's roots
 * (`assembleRoots`). Bump it
 * with any change to them that changes a cut: a cut kept under another version is another key,
 * never read.
 * @internal Read by cutStore.test.ts.
 */
export const CUT_STORE_VERSION = 10

/** What the store keeps under a key: a cut, and the digest of the whole of it (`entryDigest`),
 *  written with it and checked when it is read back.
 *  @internal Read by the stores of the tests (`cutStore.fixture.ts`). */
export interface KeptCut {
  readonly cut: PageCutPayload
  readonly digest: number
}

/** Where cuts are kept, by key. */
export interface CutStore {
  /** What is kept under `key`, unread: the caller checks it reads as a kept cut. */
  get(key: string): Promise<unknown>
  /** Keeps `kept` under `key`, in place of what was. Resolves once the store holds its own copy —
   *  the caller may then transfer the buffers — not once the copy is written. */
  put(key: string, kept: KeptCut): Promise<void>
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

/** The key a cut is kept under: the answer's layout (`PAGE_TASK_PROTOCOL`), the store's version of
 *  the JavaScript that shapes a cut (`CUT_STORE_VERSION`), the module that cut it, the task, and
 *  what it was made of: a change to any of them is another key, never a stale cut. */
const keyOf = async (op: string, source: ArrayBuffer) =>
  `${PAGE_TASK_PROTOCOL}/${CUT_STORE_VERSION}/${await sdkWasmIdentity()}/${op}/${await sha256Hex(source)}`

/** True when `value` reads as a kept cut: a cut — its pages, each with its indices and its bytes,
 *  its groups and its culling — and the digest it was written with, which the whole of it, read
 *  back, still gives. */
function readsAsKept(value: unknown): value is KeptCut {
  const { cut, digest } = (value ?? {}) as Partial<KeptCut>
  return (
    Array.isArray(cut?.pages) &&
    Array.isArray(cut.groups) &&
    !!cut.culling &&
    cut.pages.every(
      (page) => page?.index instanceof Uint32Array && page.geometry instanceof Uint8Array,
    ) &&
    digest === entryDigest(cut)
  )
}

/** The cut `store` kept under `key`, where it reads as one. */
async function keptAt(store: CutStore, key: string) {
  const kept = await store.get(key).catch(() => undefined)
  return readsAsKept(kept) ? kept.cut : undefined
}

/** The cut `store` kept of `source` by the task `op`; none where it kept none or cannot be asked. */
export async function keptCut(op: string, source: ArrayBuffer, store: CutStore | null) {
  const key = store && (await keyOf(op, source).catch(() => null))
  return store && key ? keptAt(store, key) : undefined
}

/**
 * The cut `op` makes of `source`: the one `store` kept under the same key when it reads back whole
 * (`readsAsKept`), else `make`'s, handed to `store` with its digest in place of what was kept —
 * an entry damaged, or of another shape, is dropped so. A store that fails keeps nothing, and so
 * does a thread that takes no digest (no `crypto.subtle` off a secure origin): the cut never depends
 * on either. No store, no digest is taken.
 */
export async function keptOrMade(
  op: string,
  source: ArrayBuffer,
  make: () => Promise<PageCutPayload>,
  store: CutStore | null,
): Promise<PageCutPayload> {
  const key = store && (await keyOf(op, source).catch(() => null))
  if (!store || !key) return make()
  const kept = await keptAt(store, key)
  if (kept) return kept
  const cut = await make()
  await store.put(key, { cut, digest: entryDigest(cut) }).catch(() => {})
  return cut
}
