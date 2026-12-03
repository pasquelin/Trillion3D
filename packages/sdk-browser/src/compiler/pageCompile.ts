/**
 * The model compiler run in the page (`browserCompile.ts`): its module fetched and compiled, the
 * host worker that runs it, the job's files and command line, its answer read as the Node adapter
 * reads it (`compilerRun.ts`). A family of its own (`../session/host/families.ts`): a page that
 * compiles nothing downloads none of it.
 */
import { DEFAULT_SCOPE } from '../../../sdk-core/src/contracts/base.ts'
import { EngineError } from '../../../sdk-core/src/contracts/cache.ts'
import { compiledUnderPolicy } from '../geometry/cluster/policyRefusals.ts'
import type { EngineErrorCode } from '../../../sdk-core/src/contracts/errorCodes.ts'
import {
  DEFAULT_TRIANGLE_BUDGET,
  MAX_THREADS,
  MAX_WASM_RAM_BUDGET_MB,
} from '../../../sdk-core/src/contracts/compilerAbi.ts'
import { memoryRefusal } from '../../../sdk-core/src/contracts/allocation.ts'
import type {
  CompilationPointer,
  CompilationResult,
  CompiledNodeList,
  CompilerEvent,
} from '../../../sdk-core/src/contracts/compilerJob.ts'
import { clampLowWins } from '../../../math/src/scalar/reals.ts'
import { readCompiledManifest } from '../../../sdk-core/src/manifest/compiled.ts'
import type { RagdollAsset } from '../../../sdk-core/src/physics/ragdoll/engine.ts'
import { readTableRagdoll } from '../../../sdk-core/src/scene/core/tableRagdoll.ts'
import { createDeferred } from '../../../sdk-core/src/runtime/deferred.ts'
import {
  CANCEL_GRACE_MS,
  COMPILER_CANCEL_LINE,
  compilationResult,
  compilerOutcome,
  compilerStreams,
  fitRagdollFlag,
  listArguments,
  prepareArguments,
  readyAnswer,
  type CompilerErrorOf,
  type CompilerRefusal,
} from '../../../sdk-core/src/runtime/compilerRun.ts'
import { waited } from '../../../sdk-core/src/runtime/sharedRead.ts'
import { optionalFile } from '../geometry/cluster/checked.ts'
import { besideModule, startModuleWorker } from '../session/host/besideModule.ts'
import {
  BROWSER_RAM_BUDGET_MB,
  type BrowserCompilation,
  type BrowserListOptions,
  type BrowserPrepareOptions,
  type BrowserSource,
} from './browserCompile.ts'
import type { HostEnd, HostJob } from './compilerHost.ts'
import type { HostIn, HostOut } from './compilerHostWorker.ts'
import { jobMemory, MEMORY_REFUSED_EVENT, megabytesOf, wantOfMemory } from './wasmLimits.ts'
import { memoryLimits, type MemoryPages } from '../wasm/wasmMemory.ts'
import { errorText } from '../../../sdk-core/src/runtime/errorText.ts'
import { withBakedGraphs } from '../materials/graph/bake/bakedMaterials.ts'

/** The folders the sources and the cache lie in, in the module's files. */
const INPUT = '/input/'
const CACHE = '/cache'

/** The page's errors: the engine's, carrying the compiler's code and, when the compiler printed
 *  it, its public id, its cause and its action (`compilerRun.ts`). */
const engineError: CompilerErrorOf = (printed, detail, told) => {
  // The compiler's catalogue is its own: a code it prints is kept as it is.
  const code = printed as EngineErrorCode
  const message = detail ?? code
  if (!told?.id) return new EngineError(code, message)
  const { id, cause, action } = told
  return new EngineError(code, `${id} ${code}: ${message}`, { id, cause, action })
}

/** The compiler's module and the limits of the memory it imports (`memoryLimits`), fetched
 *  (`checked`) and compiled once per address. */
const modules = new Map<string, Promise<{ module: WebAssembly.Module; limits: MemoryPages }>>()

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
        const module = await compiledUnderPolicy('The compiler (its WebAssembly)', href, () =>
          WebAssembly.compile(bytes),
        )
        return { module, limits: memoryLimits(bytes) }
      } catch (error) {
        // The page's policy refusing it is said by name (`compiledUnderPolicy`).
        if (error instanceof EngineError) throw error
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
 * `Atomics.waitAsync`, which the host waits with; the file to compile among the sources; a budget
 * the job's memory is sized from (`jobMemory`), a positive number of MB — a `NaN` made of an absent
 * `navigator.deviceMemory` sizes none, and the host would fail before the compiler refused it.
 */
function refusal(source: BrowserSource, ramBudgetMb: number) {
  if (!globalThis.crossOriginIsolated)
    return engineError(
      'COMPILER_PLATFORM_UNSUPPORTED',
      "the page is not cross-origin isolated: the compiler's threads share one memory",
    )
  if (typeof (Atomics as { waitAsync?: unknown }).waitAsync !== 'function')
    return engineError('COMPILER_PLATFORM_UNSUPPORTED', 'this browser has no Atomics.waitAsync')
  if (!source.files.has(source.main))
    return engineError('INVALID_OPTIONS', `${source.main} is not among the files`)
  if (!(Number.isFinite(ramBudgetMb) && ramBudgetMb > 0))
    return engineError(
      'INVALID_OPTIONS',
      `ramBudgetMb must be a positive number, not ${ramBudgetMb}`,
    )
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

/**
 * Why a run stopped for memory, named, else null: the browser refusing the job its memory, or a
 * thread's trap for want of it (`wantOfMemory`, over the compiler's own `allocationRefused`) — its
 * budget spent (`COMPILER_MEMORY`), or the browser refusing to grow it within its end.
 */
function memoryStop(
  end: HostEnd,
  memory: MemoryPages,
  ramBudgetMb: number,
  allocationRefused?: CompilerEvent,
) {
  const what = `The compilation's memory of ${megabytesOf(memory.maximum)} MB`
  if (end.memoryRefused !== undefined) return memoryRefusal(what, end.memoryRefused)
  if (end.trap === undefined) return null
  const want = wantOfMemory(allocationRefused, memory.maximum)
  if (!want) return null
  if (want.by === 'browser') return memoryRefusal(`${what}, growing`, want.asked)
  const raise = `raise ramBudgetMb (${ramBudgetMb}), at most ${MAX_WASM_RAM_BUDGET_MB}`
  return engineError(
    'COMPILER_MEMORY',
    `${what} is spent (an allocation of ${want.asked} bytes refused): ${raise}, or compile the ` +
      'model on a machine',
  )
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

/** The command line of `prepareInBrowser`'s job (`pageJob`), its material graphs translated as
 *  the Node adapter translates them (`withBakedGraphs`). */
export function pagePrepareArguments(source: BrowserSource, options: BrowserPrepareOptions) {
  const [job, named] = pageJob(source, options)
  return prepareArguments(job, withBakedGraphs(named), engineError)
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
  const ramBudgetMb = options.ramBudgetMb ?? BROWSER_RAM_BUDGET_MB
  const refused = refusal(source, ramBudgetMb)
  if (refused) throw refused
  const args = line()
  const { module, limits } = await loadedModule(options)
  const memory = jobMemory(limits, ramBudgetMb)
  // A failure of the streams — a line past the limit, an `onProgress` that throws — ends the run
  // at once, as the Node adapter ends its process: the run rejects with it.
  let failure: unknown = null
  let host: ReturnType<typeof runHost> | null = null
  const fail = (error: unknown) => {
    failure ??= error
    host?.kill()
  }
  // The compiler's own word of a refused allocation (`MEMORY_REFUSED_EVENT`), kept for `memoryStop`.
  let allocationRefused: CompilerEvent | undefined
  const streams = compilerStreams(engineError, fail, (event) => {
    if (event.event === MEMORY_REFUSED_EVENT) allocationRefused = event
    options.onProgress?.(event)
  })
  const inputs = [
    { folder: INPUT, files: source.files },
    { folder: CACHE, files: options.cache ?? new Map() },
  ]
  host = runHost({ module, memory, args, inputs, output: CACHE }, options.signal, (fd, text) =>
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
  const stop = memoryStop(end, memory, ramBudgetMb, allocationRefused)
  if (stop) throw stop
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

/** `prepareInBrowser`'s run: the job's answer read as a pointer, its manifest read from the cache
 *  folder the run ended with. */
export async function prepareInPage(
  source: BrowserSource,
  options: BrowserPrepareOptions,
): Promise<BrowserCompilation> {
  const { answer, files } = await answerInPage<CompilationPointer>(source, options, () =>
    pagePrepareArguments(source, options),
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

/** `listNodesInBrowser`'s run: the job's answer, a node list, and the cache folder. */
export async function listNodesInPage(
  source: BrowserSource,
  options: BrowserListOptions,
): Promise<CompiledNodeList & Pick<BrowserCompilation, 'files'>> {
  const { answer, files } = await answerInPage<CompiledNodeList>(source, options, () =>
    listArguments(...pageJob(source, options), engineError),
  )
  return { ...readyAnswer(answer, engineError), files }
}

/** A ragdoll's fit (`FIT_RAGDOLL_OPTION`), the compile's own (`ragdoll.refit`, `ragdoll.fitPart`):
 *  the job's answer, its ragdoll read as the tables' is (`readTableRagdoll`) — `null` for none —,
 *  and the cache folder; the bones of the node ranks `forced` made parts too. */
export async function fitRagdollInPage(
  source: BrowserSource,
  options: BrowserListOptions,
  forced: readonly number[],
): Promise<{ ragdoll: RagdollAsset | null } & Pick<BrowserCompilation, 'files'>> {
  const { answer, files } = await answerInPage<{ status: 'ready'; ragdoll: unknown }>(
    source,
    options,
    () => listArguments(...pageJob(source, options), engineError, fitRagdollFlag(forced)),
  )
  return { ragdoll: readTableRagdoll(readyAnswer(answer, engineError).ragdoll), files }
}
