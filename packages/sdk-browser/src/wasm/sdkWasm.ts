import { shippedBytes, sourceBytes, type ByteSource } from '../geometry/cluster/shippedBytes.ts'
import { retriableError } from '../geometry/cluster/checked.ts'
import { sha256Hex } from '../geometry/streaming/sha256Hex.ts'
import { EngineError } from '../../../sdk-core/src/contracts/cache.ts'
import { madeAt } from '../../../sdk-core/src/contracts/allocation.ts'
import { ownMemoryPages, PAGE_BYTES } from './wasmMemory.ts'
import { compiledUnderPolicy } from '../geometry/cluster/policyRefusals.ts'

/**
 * Loader of the SDK WebAssembly module (`packages/page-codec-wasm`). There is only one module,
 * hence one instantiation and one linear memory for each thread that runs a kernel — the page's,
 * made with its first engine (`../session/engine/factory.ts`, `loadEngineCode`), and each page
 * worker's that cuts (`../geometry/runtime/runtimeCut.ts`): `requireSdkWasm` remembers it, and the
 * core batch kernels (`wasmArena.ts`, `../geometry/decode/batchRuntime.ts`) work in that same
 * memory. The module imports nothing and exports only its linear memory and its functions.
 */

/** Module exports: the batch compute kernels and their arena. */
export type SdkWasm = {
  memory: WebAssembly.Memory
  math_contract(): number
  /** The layout of the run-time cut's answer it writes (`CUT_VERSION`), the words of the request
   *  block it reads (`REQUEST_WORDS`) and the geometry page format it checks: checked with its
   *  compute contract when the engine is made (`../geometry/decode/batchState.ts`, `contracted`). */
  cut_version(): number
  request_words(): number
  page_version(): number
  math_simd(): number
  arena_alloc(bytes: number): number
  arena_free(offset: number, bytes: number): void
  math_box_transform_batch(out: number, boxes: number, mats: number, n: number): void
  math_multiply_matrix4_batch(out: number, a: number, b: number, n: number): void
  /** The answer the last build holds, sized only once built (`page-codec-wasm/src/wasm/held.rs`): its
   *  byte offset and length in linear memory, and its release; read through `takeHeld`
   *  (`wasmArena.ts`). */
  held_at(): number
  held_length(): number
  held_free(): void
  /** The page encoder alone, over the run-time cut's request block (`../geometry/codec/pageRequest.ts`):
   *  0 written, the page held; 1 refused, its code in the answer block. */
  encode_page(request: number, answer: number): number
  /** The run-time cut (`geometry-rust/src/wasm.rs`): the triangles of the same request block cut as
   *  the compiler cuts them, under `flags` (`wasm/cutAbi.ts`); 0 with the cut held and its length in
   *  word 0 of `answer`, 1 with a refusal's code there. */
  runtime_cut(request: number, flags: number, answer: number): number
  /** The run-time assembly (`geometry-rust/src/wasm.rs`): the placements at `instances` of the
   *  parts at `parts`, whose roots the request block holds, merged into the levels above them;
   *  answered as `runtime_cut` answers, each placement's parent with the cut. */
  runtime_assembly(
    request: number,
    parts: number,
    partCount: number,
    instances: number,
    instanceCount: number,
    answer: number,
  ): number
  /** A static surface's cut shared by the page workers (`geometry-rust/src/wasm/shared.rs`): each
   *  begins its own over the request block under `flags` (`cut_share_begin`: `CUT_LEVELS` or not,
   *  the handle in word 0 of `answer`),
   *  plans each level (its group count, 0 once climbed), reduces the groups it is dealt (their
   *  bytes held), takes every group's in order, and the leader finishes it, answered as
   *  `runtime_cut` answers; `cut_share_drop` lets a handle go. Absent from a module built before
   *  them: the cut then runs on one worker. */
  cut_share_begin?(request: number, flags: number, answer: number): number
  cut_share_plan?(handle: number): number
  cut_share_reduce?(handle: number, groups: number, count: number, answer: number): number
  cut_share_take?(handle: number, written: number, length: number, answer: number): number
  cut_share_finish?(handle: number, answer: number): number
  cut_share_drop?(handle: number): void
  /** The page decoder (`../geometry/codec/geometryPage.ts`): `page_check` gates a page's header and
   *  answers its counts, `page_unpack` writes its indices and attributes into a block of the
   *  decoded bytes, `page_resident` writes the resident page the install pass writes into the pool
   *  and holds it; each 0 when it succeeds, 1 with the refusal's code in the answer block. `pool`
   *  is the block that says where the pool lies, for a page that names the vertices of other
   *  clusters (`POOL_WORDS`), 0 for a page that names none. */
  page_check(data: number, length: number, maxDecodedBytes: number, answer: number): number
  page_resident(
    data: number,
    length: number,
    maxDecodedBytes: number,
    answer: number,
    pool: number,
  ): number
  page_unpack(
    data: number,
    length: number,
    maxDecodedBytes: number,
    answer: number,
    out: number,
    pool: number,
  ): number
  /** The culling hierarchy of pages built apart (`../geometry/codec/cullingBuilder.fixture.ts`): 0
   *  built, the answer held; 1 refused. */
  culling_build(records: number, count: number, meta: number): number
  /** The retained ranks' marks (`page-codec-wasm/src/wasm/ranks.rs`): one pass over the bootstrap,
   *  shown and cut lists of packed pages — `lists` three byte offsets, `lens` their lengths — and
   *  the bundles of the cut's pages, written into `marked`, their count answered. Every argument
   *  but `pages`, `pass` and `capacity` is a byte offset into the arena
   *  (`../geometry/streaming/hostRanks.ts`). */
  ranks_mark(
    rankOf: number,
    pages: number,
    starts: number,
    ranks: number,
    tabled: number,
    pageStarts: number,
    pageRanks: number,
    lists: number,
    lens: number,
    passes: number,
    closed: number,
    pass: number,
    capacity: number,
    marked: number,
  ): number
}

/** The instantiation: the module, or none where it cannot run here; rejected with the engine's
 *  error (`instantiate`). Kept as `held` keeps. */
let pending: Promise<SdkWasm | null> | null = null
let ready: SdkWasm | null = null
/** The module's bytes, read from the source the first ask names — what it is instantiated
 *  from —, and their digest once asked (`sdkWasmIdentity`). Each kept as `held` keeps. */
let bytes: Promise<Uint8Array<ArrayBuffer>> | null = null,
  identity: Promise<string> | null = null

/**
 * THE ONE RULE OF WHAT THIS LOADER KEEPS: `made`, which its holder keeps — the bytes, the digest,
 * the instantiation —, the holder let go (`forget`) on every failure but one another request
 * would meet again (`retriableError`): the server's refusal of the file, a 4xx, or its address cut
 * off — the page's security policy among them. A read the network or the server failed, a memory the browser refused as the memory a page
 * holds changes, the engine's own defect, are made again at the next ask, where the failure would
 * answer every ask until the page reloads; a refusal that would fail again stays kept, said at
 * every ask without asking the server again.
 */
function held<T>(made: Promise<T>, forget: () => void) {
  return made.catch((error: unknown) => {
    if (retriableError(error)) forget()
    throw error
  })
}

/** Resource shipped next to the module: the browser takes it by URL, not from disk; its copy as
 *  code where the page's policy refuses that fetch (`shippedBytes`). */
const resource = () =>
  shippedBytes(new URL('./kernels.wasm', import.meta.url).href, {
    copy: new URL('./kernels.wasm.js', import.meta.url).href,
  })

/** The module's bytes (`bytes`), read from `source` at the first ask, as a byte view
 *  (`sourceBytes`). */
const moduleBytes = (source: ByteSource) =>
  (bytes ??= held(sourceBytes(source), () => {
    bytes = null
  }))

/** The module compiled once in this thread, and the pages of the memory it defines
 *  (`ownMemoryPages`) — what an instance asks and what a worker is handed (`sharedSdkWasm`) —, or
 *  none where it cannot run here. Kept as `held` keeps. */
type Compiled = { module: WebAssembly.Module; pages: number }
let compiled: Promise<Compiled | null> | null = null

/** The name the module's errors carry. */
const MODULE_NAME = 'The SDK module (kernels.wasm)'
/** The name a refused compile carries: the bytes it says are the module's it compiled. */
const COMPILE_NAME = 'The compile of the SDK module (kernels.wasm)'

/** `source`'s bytes compiled (`compiledUnderPolicy`: a compile the page's security policy refuses
 *  is `RESOURCE_BLOCKED_BY_POLICY`), through the engine's door to its stores (`madeAt`): a compile
 *  the browser refuses memory is `MEMORY_REFUSED`, compiled again at the next ask (`held`). None
 *  where WebAssembly is absent or the module cannot run here (a `CompileError`). A read that
 *  failed rejects as it failed. */
async function compile(source: ByteSource): Promise<Compiled | null> {
  if (typeof WebAssembly === 'undefined') return null
  const bytes = await moduleBytes(source)
  try {
    const module = await madeAt(COMPILE_NAME, bytes.byteLength, 1, () =>
      compiledUnderPolicy(MODULE_NAME, 'kernels.wasm', () => WebAssembly.compile(bytes)),
    )
    return { module, pages: ownMemoryPages(bytes) }
  } catch (error) {
    if (error instanceof WebAssembly.CompileError) return null
    throw error
  }
}

/** The module compiled once (`compile`), or the one a worker was handed (`adoptSdkWasm`). */
const compiledModule = (source: ByteSource) =>
  (compiled ??= held(compile(source), () => {
    compiled = null
  }))

/** The module instantiated from its one compile (`compiledModule`), through the engine's door to
 *  its stores (`madeAt`) for the memory it defines. A browser that refuses it — each
 *  WebAssembly memory reserves its address space, which a renderer runs out of — is
 *  `MEMORY_REFUSED`, asked again by the next caller (`requireSdkWasm`, `held`); a start no store may
 *  ask is the engine's defect, said at every ask; a compile the page's security policy refuses
 *  (`compiledUnderPolicy`) is `RESOURCE_BLOCKED_BY_POLICY`, said at every ask; a module that cannot
 *  run here never can. A read that failed — a body cut on its way among them — rejects as it
 *  failed: no module that cannot run here. */
async function instantiate(source: ByteSource): Promise<SdkWasm | null> {
  const made = await compiledModule(source)
  if (!made) return null
  try {
    const door = 'The memory of the SDK module (kernels.wasm)'
    const instance = await madeAt(door, made.pages, PAGE_BYTES, () =>
      compiledUnderPolicy(MODULE_NAME, 'kernels.wasm', () =>
        WebAssembly.instantiate(made.module, {}),
      ),
    )
    return (ready = instance.exports as unknown as SdkWasm)
  } catch (error) {
    if (error instanceof EngineError) throw error
    return null
  }
}

/**
 * The module, instantiated once and for all, or an error naming that the page encoder has nowhere
 * to run: the run-time cut writes its pages with it and has no second encoder. The host may supply
 * the bytes — that is what Node does, which cannot follow a file URL with `fetch`. Every failure
 * but one another request would meet again (a 4xx, an address cut off) is made again at the next
 * call (`held`).
 * @throws EngineError `RESOURCE_BLOCKED_BY_POLICY` when the page's Content-Security-Policy refuses
 *   the module's compile (`script-src` without `'wasm-unsafe-eval'`), or its file where the module
 *   is read from no copy (`shippedBytes`), kept and said at every call (`held`);
 *   `RESOURCE_HTTP_ERROR` when the module's file could not be read — nor its copy, where the
 *   page's policy refused the file —, asked again
 *   at the next call unless that read would fail again (`held`) — a body cut on its way rejects with its
 *   own error, asked again too; `MEMORY_REFUSED` when the browser refused the module its memory,
 *   its bytes said, asked again at the next call; `INTERNAL` when the module asks a start no store
 *   may.
 */
export async function requireSdkWasm(source: ByteSource = resource): Promise<SdkWasm> {
  const module = await (pending ??= held(instantiate(source), () => {
    pending = null
  }))
  if (!module || typeof module.encode_page !== 'function') throw new Error('SDK_WASM_UNAVAILABLE')
  return module
}

/** The digest of the module's bytes (`moduleBytes`), taken at the first ask and never by
 *  instantiating it: what a result it made is kept under, so that another build of it never reads
 *  one (`../geometry/runtime/cutStore.ts`) — a page worker answering from that store holds no
 *  memory of the module's, which only one that runs a kernel takes. A read that failed is asked
 *  again at the next ask (`held`). */
export function sdkWasmIdentity() {
  return (identity ??= held(moduleBytes(resource).then(sha256Hex), () => {
    identity = null
  }))
}

/** What a page worker is handed as it starts (`../geometry/work/pool.ts`): the module compiled on
 *  this thread — a `WebAssembly.Module` crosses `postMessage` with its compiled code —, its memory's
 *  pages and its digest, so that no worker reads, compiles nor hashes it again: each did, 100 to 300
 *  ms before its first cut. */
export type SharedSdkWasm = Compiled & { identity: string }

/** The module compiled here, to hand to a worker (`SharedSdkWasm`); none where it cannot run here
 *  or its read or compile failed — the worker then reads it itself, as it would alone. */
export async function sharedSdkWasm(source: ByteSource = resource): Promise<SharedSdkWasm | null> {
  try {
    const made = await compiledModule(source)
    return made && { ...made, identity: await sdkWasmIdentity() }
  } catch {
    return null
  }
}

/** A worker's module, handed by the thread that compiled it (`sharedSdkWasm`): its next
 *  instantiation (`requireSdkWasm`) and digest (`sdkWasmIdentity`) read no byte. One already asked
 *  here is kept. */
export function adoptSdkWasm({ module, pages, identity: digest }: SharedSdkWasm) {
  compiled ??= Promise.resolve({ module, pages })
  identity ??= Promise.resolve(digest)
}

/** The module once `requireSdkWasm` has resolved, for the code that runs after its family has
 *  loaded (`../session/host/families.ts`) and cannot wait: an error naming that it was not awaited. */
export function loadedSdkWasm(): SdkWasm {
  if (!ready) throw new Error('SDK_WASM_UNAVAILABLE')
  return ready
}
