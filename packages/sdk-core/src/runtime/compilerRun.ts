/**
 * One run of the model compiler, wherever its program runs — a native process (`sdk-node`) or its
 * WebAssembly in the page's workers (`sdk-browser`): the job's command line, its two streams read
 * line by line (the error stream's events, the output's answer), the outcome of its exit, and the
 * result `prepare` returns. Each host only starts the program, moves its bytes and makes its errors.
 */
import type { AssetScope } from '../contracts/base.ts'
import {
  DEFAULT_SIMPLIFICATION,
  FIT_RAGDOLL_OPTION,
  LIST_NODES_OPTION,
} from '../contracts/compilerAbi.ts'
import { compilerArguments, type CompilerJob } from '../contracts/compilerArguments.ts'
import { GRAPH_SETTING } from '../contracts/materialAbi.ts'
import type { MaterialsOption } from '../contracts/materialOptions.ts'
import { isRecord } from '../contracts/nameMatch.ts'
import type {
  CompilationPointer,
  CompilationResult,
  CompilerEvent,
  PrepareOptions,
} from '../contracts/compilerJob.ts'
import { lineReader } from './compilerLines.ts'

/** The line a host writes to the compiler's input to stop every job it runs. */
export const COMPILER_CANCEL_LINE = '{"cancel":"*"}\n'
/** Grace period between a cooperative cancel request on the input and a hard stop. */
export const CANCEL_GRACE_MS = 5000

/** What the compiler prints beside a code the catalogue knows (`cli/messages.rs`): its public id,
 *  its cause and its action. */
interface CompilerTold {
  id?: string
  cause?: string
  action?: string
}

/** How a host makes its errors: a catalogue code, its detail, and what the compiler printed beside
 *  the code, when it printed the code. */
export type CompilerErrorOf = (code: string, detail?: string, told?: CompilerTold) => Error

/** What the compiler prints on its output when it refuses a job or a batch. */
export type CompilerRefusal = { status: 'error'; code?: string; message?: string } & CompilerTold

/** The fields of one `prepare` job a host fixes: its files, its scope, its budget, its memory. */
interface PrepareJob {
  source: string
  cache: string
  scope: AssetScope
  budget: number
  /** The memory the job has when its options name none, in MB. */
  ramBudgetMb: number
}

/**
 * The compiler's command line for one `prepare` job: `resourceBaseUrl` required, the job's fields,
 * then its HLOD and every other option it names (`compilerArguments`). What does not read is the
 * job's refusal, as the compiler's: `INVALID_OPTIONS`.
 */
export function prepareArguments(
  job: PrepareJob,
  options: Omit<PrepareOptions, 'executable' | 'onProgress'> | undefined,
  error: CompilerErrorOf,
): string[] {
  if (typeof options?.resourceBaseUrl !== 'string' || !options.resourceBaseUrl)
    throw error('INVALID_OPTIONS', 'resourceBaseUrl is required')
  const fields: CompilerJob = {
    source: job.source,
    cache: job.cache,
    scope: job.scope,
    triangleBudget: String(job.budget),
    threads: options.threads,
    ramBudgetMb: String(options.ramBudgetMb ?? job.ramBudgetMb),
    resourceBaseUrl: options.resourceBaseUrl,
    simplification: options.simplification ?? DEFAULT_SIMPLIFICATION,
  }
  try {
    return compilerArguments(fields, options)
  } catch (refused) {
    if (refused instanceof TypeError) throw error('INVALID_OPTIONS', refused.message)
    throw refused
  }
}

/** A host's compile options `O` as a node list takes them (`listArguments`): a list rewrites no
 *  image address, so it needs no `resourceBaseUrl`. */
export type ListOptionsOf<O> = Omit<O, 'resourceBaseUrl'> & {
  /** The address the model's files load from; a node list needs none. */
  resourceBaseUrl?: string
}

/** `materials` with no material's `graph`: a node list and a ragdoll's fit bake nothing, so the
 *  host translates no graph for them and the compiler reads none. */
function withoutGraphs(materials?: MaterialsOption): MaterialsOption | undefined {
  if (!isRecord(materials)) return materials
  const kept = Object.entries(materials).map(([name, settings]) => [
    name,
    isRecord(settings)
      ? Object.fromEntries(Object.entries(settings).filter(([key]) => key !== GRAPH_SETTING))
      : settings,
  ])
  return Object.fromEntries(kept) as MaterialsOption
}

/** The compiler's command line for the node list (`LIST_NODES_OPTION`) of the job `job` — or what
 *  another `flag` that reads the source without compiling it asks, its ragdoll's fit
 *  (`fitRagdollFlag`) —: its compile's (`prepareArguments`), with or without a `resourceBaseUrl`,
 *  its materials drawn by no graph (`withoutGraphs`). */
export function listArguments(
  job: PrepareJob,
  options: ListOptionsOf<Omit<PrepareOptions, 'executable' | 'onProgress'>>,
  error: CompilerErrorOf,
  flag = LIST_NODES_OPTION,
): string[] {
  const named = {
    ...options,
    resourceBaseUrl: options.resourceBaseUrl || './',
    materials: withoutGraphs(options.materials),
  }
  return [flag, ...prepareArguments(job, named, error)]
}

/** The flag of a ragdoll's fit (`FIT_RAGDOLL_OPTION`), the bones of the node ranks `forced` made
 *  parts too: their JSON list after its `=`, none named alone. */
export const fitRagdollFlag = (forced: readonly number[]) =>
  forced.length ? `${FIT_RAGDOLL_OPTION}=${JSON.stringify(forced)}` : FIT_RAGDOLL_OPTION

/**
 * The readers of the compiler's two streams, fed their text as it comes: the error stream's lines
 * are its events, handed to `onEvent`, the last error among them kept; the output's last line is
 * its answer. A line past the limit, or an `onEvent` that throws, is the run's failure (`fail`).
 */
export function compilerStreams(
  error: CompilerErrorOf,
  fail: (error: unknown) => void,
  onEvent?: (event: CompilerEvent) => void,
) {
  let lastError: Error | null = null
  let answer = ''
  const overflow = () => fail(error('COMPILER_LINE_LIMIT'))
  const output = lineReader((line) => (answer = line), overflow)
  const events = lineReader((line) => {
    let event: CompilerEvent
    try {
      event = JSON.parse(line) as CompilerEvent
    } catch {
      lastError = error('COMPILER_EXIT', line)
      return
    }
    if (event.status === 'error')
      lastError = error(event.code ?? 'COMPILER_EXIT', event.message ?? line, event as CompilerTold)
    try {
      onEvent?.(event)
    } catch (thrown) {
      fail(thrown)
    }
  }, overflow)
  return { output, events, answer: () => answer, lastError: () => lastError }
}

/**
 * A batch prints its summary whatever happened to its jobs: exit code 2 only says "not every job is
 * ready", and the summary says which ones were not. Reading the exit code alone turned a `partial`
 * batch — one model prepared, one refused — into an IO error carrying no jobs at all, although the
 * summary had already been decoded. A refusal of the batch itself (`{"status":"error"}`, no `jobs`)
 * is not a summary and still rejects.
 */
function isBatchSummary(output: unknown): boolean {
  const summary = output as { status?: unknown; jobs?: unknown } | null
  return (
    !!summary &&
    Array.isArray(summary.jobs) &&
    (summary.status === 'ready' || summary.status === 'partial' || summary.status === 'failed')
  )
}

/** What the compiler's last output line and exit code make of the run: its answer, or the error. */
export function compilerOutcome<T>(
  answer: string,
  code: number | null,
  lastError: Error | null,
  error: CompilerErrorOf,
): { value: T } | { error: unknown } {
  let output: T | null = null
  try {
    output = JSON.parse(answer) as T
  } catch {
    /* Missing or partial answer: reported below. */
  }
  if (isBatchSummary(output)) return { value: output as T }
  if (code !== 0) {
    const refusal = output as CompilerRefusal | null
    return {
      error: refusal?.code
        ? error(refusal.code, refusal.message, refusal)
        : (lastError ?? error('COMPILER_EXIT', `exit code ${code}`)),
    }
  }
  if (!output) return { error: error('COMPILER_NO_POINTER') }
  return { value: output }
}

/** The answer of a job that answered — a compile's pointer, a listing's nodes —, refused when the
 *  job is not ready. */
export function readyAnswer<T extends { status: 'ready' }>(
  answer: T | CompilerRefusal,
  error: CompilerErrorOf,
): T {
  if (answer.status !== 'ready')
    throw error(answer.code ?? 'COMPILER_NOT_READY', answer.message, answer)
  return answer
}

/** `prepare`'s result: the compiled manifest, and what the run measured of itself. */
export function compilationResult(
  manifest: CompilationResult,
  pointer: CompilationPointer,
): CompilationResult {
  return {
    ...manifest,
    // What the run measured of itself is on the pointer alone: the manifest on disk describes the
    // product, the same bytes whatever the cache held, and an older head's report is not
    // this run's.
    metrics: pointer.metrics,
    reusedPages: pointer.reusedPages ?? null,
    url: pointer.url,
    pointer: pointer.pointer,
    cache: pointer.cache,
    reused: pointer.reused ?? null,
  }
}
