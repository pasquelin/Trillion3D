/**
 * The model compiler in the page: the native compiler (`trillion3d-compiler`) built for
 * WebAssembly, run in workers (`compilerHostWorker.ts`), with the very options, events and answer
 * of `prepare` — its command line, its streams, its outcome and its result made by the same code
 * as the Node adapter's (`compilerRun.ts`) —, its HLOD baked on the page's GPU. It reads the
 * sources it is handed and returns the cache folder it wrote, file by file, which a page serves as
 * any compiled model's (`world.scene.load`) and may hand back to the next compilation of the same
 * model, which then keeps what did not change.
 */
import { DEFAULT_SCOPE, type AssetScope } from '../../../sdk-core/src/contracts/base.ts'
import { EngineError } from '../../../sdk-core/src/contracts/cache.ts'
import {
  DEFAULT_TRIANGLE_BUDGET,
  MAX_THREADS,
} from '../../../sdk-core/src/contracts/compilerAbi.ts'
import type {
  CompilationPointer,
  CompilationResult,
  CompiledNodeList,
  PrepareOptions,
} from '../../../sdk-core/src/contracts/compilerJob.ts'
import { clampLowWins } from '../../../math/src/scalar/reals.ts'
import { readCompiledManifest } from '../../../sdk-core/src/manifest/compiled.ts'
import { createDeferred } from '../../../sdk-core/src/runtime/deferred.ts'
import {
  CANCEL_GRACE_MS,
  COMPILER_CANCEL_LINE,
  compilationResult,
  compilerOutcome,
  compilerStreams,
  listArguments,
  prepareArguments,
  readyAnswer,
  type CompilerErrorOf,
  type CompilerRefusal,
  type ListOptionsOf,
} from '../../../sdk-core/src/runtime/compilerRun.ts'
import { waited } from '../../../sdk-core/src/runtime/sharedRead.ts'
import { optionalFile } from '../geometry/cluster/checked.ts'
import { besideModule, startModuleWorker } from '../session/host/besideModule.ts'
import type { HostEnd, HostJob } from './compilerHost.ts'
import type { HostIn, HostOut } from './compilerHostWorker.ts'
import { memoryLimits } from './wasmLimits.ts'
import { errorText } from '../../../sdk-core/src/runtime/errorText.ts'

/** The memory a compilation in the page may use by default, in MB: under the 4 GiB a WebAssembly
 *  module addresses, with room for its code, stacks and the files it holds. */
export const BROWSER_RAM_BUDGET_MB = 3072
/** The folders the sources and the cache lie in, in the module's files. */
const INPUT = '/input/'
const CACHE = '/cache'

/** A model's sources: every file it reads by its path from the model's folder, and the one to
 *  compile among them (a glTF's buffers and images, an OBJ's library, lie beside it). */
export interface BrowserSource {
  files: ReadonlyMap<string, Uint8Array>
  main: string
}

/** How `prepareInBrowser` compiles a model: `prepare`'s options, and what the page holds. */
export interface BrowserPrepareOptions extends Omit<
  PrepareOptions,
  'executable' | 'threads' | 'ramBudgetMb'
> {
  /** Threads the compiler may use, each a worker, at most `MAX_THREADS`.
   *  @defaultValue the page's cores, at most `MAX_THREADS` */
  threads?: number
  /** Memory the compiler may use, in MB, at most `MAX_WASM_RAM_BUDGET_MB`.
   *  @defaultValue `BROWSER_RAM_BUDGET_MB` */
  ramBudgetMb?: number
  /** Full or streamed. @defaultValue 'slice' */
  scope?: AssetScope
  /** Triangles the model keeps. @defaultValue 150000 */
  triangleBudget?: number
  /** The folder a previous compilation of the model returned: what did not change is kept. */
  cache?: ReadonlyMap<string, Uint8Array>
  /** Stops the compilation, as a cancel line stops the native one. */
  signal?: AbortSignal
  /** Where the compiler's module is. @defaultValue the module beside this one */
  compilerModule?: string | URL
}

/** What `prepareInBrowser` returns: `prepare`'s result, and the cache folder, file by file. */
export type BrowserCompilation = CompilationResult & { files: Map<string, Uint8Array> }

/** The page's errors: the engine's, carrying the compiler's code and, when the compiler printed
 *  it, its public id, its cause and its action (`compilerRun.ts`). */
const engineError: CompilerErrorOf = (code, detail, told) => {
  const message = detail ?? code
  if (!told?.id) return new EngineError(code, message)
  const { id, cause, action } = told
  return new EngineError(code, `${id} ${code}: ${message}`, { id, cause, action })
}

/** The compiler's module and its memory's limits, fetched (`checked`) and compiled once per
 *  address. */
const modules = new Map<string, Promise<Pick<HostJob, 'module' | 'limits'>>>()

function compilerModule(href: string) {
  let found = modules.get(href)
  if (!found) {
    found = optionalFile(href).then(async (response) => {
      if (!response) throw engineError('COMPILER_EXECUTABLE_MISSING', `${href} is not served`)
      // A body cut on its way is the engine's HTTP failure, as its loader names one (`checked`).
      const bytes = await response.arrayBuffer().catch((error: unknown) => {
        const details = { url: href, status: null, contentType: null }
        throw new EngineError('RESOURCE_HTTP_ERROR', `${href}: ${errorText(error)}`, details)
      })
      try {
        return { module: await WebAssembly.compile(bytes), limits: memoryLimits(bytes) }
      } catch (error) {
        throw engineError('COMPILER_EXECUTABLE_NOT_EXECUTABLE', `${href}: ${errorText(error)}`)
      }
    })
    found.catch(() => modules.delete(href))
    modules.set(href, found)
  }
  return found
}

/** The module `options` name, waited for until their signal stops the compilation. */
function loadedModule(options: BrowserListOptions) {
  const href = String(
    options.compilerModule ?? new URL('./trillion3d-compiler.wasm', import.meta.url),
  )
  return waited(compilerModule(href), options.signal).catch((error: unknown) => {
    throw options.signal?.aborted ? engineError('CANCELLED') : error
  })
}

/** The threads a compilation takes by default: the page's cores, as many as a job may use. */
function pageThreads() {
  const cores = globalThis.navigator?.hardwareConcurrency
  return cores === undefined ? undefined : clampLowWins(cores, 1, MAX_THREADS)
}

/**
 * What the page must hold before a run: cross-origin isolation, which shared memory needs;
 * `Atomics.waitAsync`, which the host waits with; the file to compile among the sources.
 */
function refusal(source: BrowserSource) {
  if (!globalThis.crossOriginIsolated)
    return engineError(
      'COMPILER_PLATFORM_UNSUPPORTED',
      "the page is not cross-origin isolated: the compiler's threads share one memory",
    )
  if (typeof (Atomics as { waitAsync?: unknown }).waitAsync !== 'function')
    return engineError('COMPILER_PLATFORM_UNSUPPORTED', 'this browser has no Atomics.waitAsync')
  if (!source.files.has(source.main))
    return engineError('INVALID_OPTIONS', `${source.main} is not among the files`)
  return null
}

/** Runs the module through a host worker, its streams' text to `output`: its exit and files once it
 *  ends. The stop `signal` asks sends the cancel line, the worker ended past the grace a native
 *  compile has (`CANCELLED`); `kill` ends it at once. */
function runHost(
  job: HostJob,
  signal: AbortSignal | undefined,
  output: (fd: 1 | 2, text: string) => void,
) {
  const worker = startModuleWorker(besideModule('compilerHostWorker', import.meta.url))
  const ended = createDeferred<HostEnd>()
  let killed: ReturnType<typeof setTimeout> | null = null
  let settled = false
  const settle = (end: HostEnd | Error) => {
    if (settled) return
    settled = true
    if (killed) clearTimeout(killed)
    signal?.removeEventListener('abort', stop)
    worker.terminate()
    if (end instanceof Error) ended.reject(end)
    else ended.resolve(end)
  }
  const stop = () => {
    if (settled || killed) return
    worker.postMessage({ type: 'input', line: COMPILER_CANCEL_LINE } satisfies HostIn)
    killed = setTimeout(() => settle(engineError('CANCELLED')), CANCEL_GRACE_MS)
  }
  const failed = (detail: string) => settle(engineError('COMPILER_EXIT', detail))
  signal?.addEventListener('abort', stop, { once: true })
  worker.onmessage = ({ data }: MessageEvent<HostOut>) => {
    if (data.type === 'output') output(data.fd, data.text)
    else settle(data.end)
  }
  worker.onerror = (event) => {
    event.preventDefault()
    failed(event.message || 'the compiler worker failed')
  }
  worker.onmessageerror = () => failed("the compiler worker's message could not be read")
  worker.postMessage({ type: 'compile', job } satisfies HostIn)
  if (signal?.aborted) stop()
  return { end: ended.promise, kill: () => failed('the run failed') }
}

/** The job `source` and `options` name in the page, as `prepareArguments` and `listArguments`
 *  take it: its files under `INPUT` and `CACHE`, the page's threads and memory where they name
 *  none. */
function pageJob<O extends BrowserListOptions>(source: BrowserSource, options: O) {
  const job = {
    source: `${INPUT}${source.main}`,
    cache: CACHE,
    ramBudgetMb: BROWSER_RAM_BUDGET_MB,
    scope: options.scope ?? DEFAULT_SCOPE,
    budget: options.triangleBudget ?? DEFAULT_TRIANGLE_BUDGET,
  }
  return [job, { ...options, threads: options.threads ?? pageThreads() }] as const
}

/** The answer of the module run in the page over `source` and the cache `options` hand it, on the
 *  command line `line` makes once the page holds what a run needs (`refusal`), and the cache
 *  folder it ended with; the error a refusal of its inputs, a stop, a failure of its streams or
 *  its outcome (`compilerOutcome`) is. */
async function answerInPage<T>(
  source: BrowserSource,
  options: BrowserListOptions,
  line: () => string[],
) {
  const refused = refusal(source)
  if (refused) throw refused
  const args = line()
  const { module, limits } = await loadedModule(options)
  // A failure of the streams — a line past the limit, an `onProgress` that throws — ends the run
  // at once, as the Node adapter ends its process: the run rejects with it.
  let failure: unknown = null
  let host: ReturnType<typeof runHost> | null = null
  const fail = (error: unknown) => {
    failure ??= error
    host?.kill()
  }
  const streams = compilerStreams(engineError, fail, options.onProgress)
  const inputs = [
    { folder: INPUT, files: source.files },
    { folder: CACHE, files: options.cache ?? new Map() },
  ]
  host = runHost({ module, limits, args, inputs, output: CACHE }, options.signal, (fd, text) =>
    (fd === 1 ? streams.output : streams.events)(text),
  )
  const end = await host.end.catch((error: unknown) => {
    throw failure ?? error
  })
  streams.output.end()
  streams.events.end()
  if (end.refused !== undefined) throw engineError('INVALID_OPTIONS', end.refused)
  if (options.signal?.aborted) throw engineError('CANCELLED')
  if (failure) throw failure
  const stopped = end.trap === undefined ? null : `the compiler stopped: ${end.trap}`
  const outcome = compilerOutcome<T | CompilerRefusal>(
    streams.answer(),
    end.exit,
    streams.lastError() ?? (stopped === null ? null : engineError('COMPILER_EXIT', stopped)),
    engineError,
  )
  if ('error' in outcome) throw outcome.error
  return { answer: outcome.value, files: end.files }
}

/**
 * Compiles the model `source` in the page, as `prepare` compiles it on a machine.
 * @param source - The model's files and the one to compile.
 * @param options - `prepare`'s options; `resourceBaseUrl` is required.
 * @returns `prepare`'s result and the compiled folder, file by file, by path from its root.
 * @throws EngineError with the compiler's code when it refuses or fails the job, `CANCELLED` once
 *   `signal` stopped it.
 */
export async function prepareInBrowser(
  source: BrowserSource,
  options: BrowserPrepareOptions,
): Promise<BrowserCompilation> {
  const { answer, files } = await answerInPage<CompilationPointer>(source, options, () =>
    prepareArguments(...pageJob(source, options), engineError),
  )
  const pointer = readyAnswer(answer, engineError)
  const manifest = await readCompiledManifest(pointer.url, async (url) => {
    const at = `native/${pointer.scope}/${url}`
    const bytes = files.get(at)
    if (!bytes) throw engineError('COMPILER_NO_POINTER', `${at} is not in the cache`)
    return bytes
  })
  return { ...compilationResult(manifest as unknown as CompilationResult, pointer), files }
}

/** How a node list runs in the page: `prepareInBrowser`'s options — the conversion and the
 *  assemblies read them —, none needing `resourceBaseUrl`. */
export type BrowserListOptions = ListOptionsOf<BrowserPrepareOptions>

/**
 * Lists the nodes of the model `source` in the page as its compile publishes them, compiling
 * nothing, as `listNodes` lists them on a machine: any format the compiler reads converted as a
 * compile converts it, each node's rank (what a rule's `match.index` names), its name, its parent,
 * whether it draws a mesh, and the scene's roots.
 * @param source - The model's files and the one to list.
 * @param options - How the compiler runs, and the options a conversion reads.
 * @returns The node list, and the cache folder file by file: a conversion's scene lies in it, which
 *   the model's `prepareInBrowser` handed it as `cache` converts no more.
 * @throws EngineError with the compiler's code when it refuses the source, `CANCELLED` once
 *   `signal` stopped it.
 */
export async function listNodesInBrowser(
  source: BrowserSource,
  options: BrowserListOptions = {},
): Promise<CompiledNodeList & Pick<BrowserCompilation, 'files'>> {
  const { answer, files } = await answerInPage<CompiledNodeList>(source, options, () =>
    listArguments(...pageJob(source, options), engineError),
  )
  return { ...readyAnswer(answer, engineError), files }
}
