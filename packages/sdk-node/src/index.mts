import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runCompiler } from './compiler/process.mts'
export { CANCEL_GRACE_MS } from '../../sdk-core/src/runtime/compilerRun.ts'
import {
  compilationResult,
  listArguments,
  prepareArguments,
  readyAnswer,
  type CompilerRefusal,
  type ListOptionsOf,
} from '../../sdk-core/src/runtime/compilerRun.ts'
export { resolveCompilerExecutable } from './compiler/executable.mts'
export { COMPILER_LINE_LIMIT } from '../../sdk-core/src/runtime/compilerLines.ts'
export { getSdkProvenance } from './compiler/provenance.mts'
import { DEFAULT_SCOPE } from '../../sdk-core/src/contracts/base.ts'
import { readCompiledManifest } from '../../sdk-core/src/manifest/compiled.ts'
import type { AssetScope } from '../../sdk-core/src/contracts/base.ts'
import type {
  BatchJob,
  BatchOptions,
  BatchOutcome,
  BatchSummary,
  CompilationJob,
  CompilationJobOptions,
  CompilationPointer,
  CompilationResult,
  CompiledNodeList,
  PrepareOptions,
} from '../../sdk-core/src/contracts/compilerJob.ts'
import { catalogueError, compilerError } from './messages/catalogue.mts'
export { DEFAULT_SCOPE }
export type {
  BatchJob,
  BatchOptions,
  BatchOutcome,
  BatchSummary,
  CompilationJob,
  CompilationJobOptions,
  CompilationPointer,
  CompilationResult,
  CompilationSummary,
  CompiledNode,
  CompiledNodeList,
  CompilerEvent,
  PrepareOptions,
  ProgressPointer,
  ProgressStream,
  ReusedFolder,
  TerminalProgress,
  TerminalProgressOptions,
} from '../../sdk-core/src/contracts/compilerJob.ts'
import {
  DEFAULT_RAM_BUDGET_MB,
  DEFAULT_TRIANGLE_BUDGET,
} from '../../sdk-core/src/contracts/compilerAbi.ts'
import { resolveHlod } from '../../sdk-core/src/contracts/hlodOptions.ts'
import { jobOptionFields } from '../../sdk-core/src/contracts/jobOptions.ts'
export { resolveVoxelize } from '../../sdk-core/src/contracts/voxelizeOptions.ts'
export type { VoxelizeOption } from '../../sdk-core/src/contracts/voxelizeOptions.ts'
export {
  resolvePartitionGrid,
  resolvePartitionGrids,
  resolvePartitionScheme,
} from '../../sdk-core/src/contracts/partitionOptions.ts'
export type {
  PartitionGridEntry,
  PartitionGridOption,
  PartitionGridSettings,
  PartitionGridSettingsWire,
  PartitionGridsOption,
  PartitionGridsWire,
  PartitionGridWire,
  PartitionHlodGrid,
  PartitionHlodLayerGrid,
  PartitionSchemeOption,
} from '../../sdk-core/src/contracts/partitionOptions.ts'
export { resolveMeshBuild } from '../../sdk-core/src/contracts/meshBuildOptions.ts'
export type {
  MeshBuildOption,
  MeshBuildRule,
  MeshBuildSettings,
} from '../../sdk-core/src/contracts/meshBuildOptions.ts'
export { resolveObjectSettings } from '../../sdk-core/src/contracts/objectOptions.ts'
export type {
  ObjectRule,
  ObjectSettings,
  ObjectSettingsOption,
  SkinnedInstanceOption,
  SkinnedInstanceSettings,
} from '../../sdk-core/src/contracts/objectOptions.ts'
export {
  resolveMaterials,
  resolveResponsive,
  resolveTemporalAntialiasing,
  responsiveLevel,
} from '../../sdk-core/src/contracts/materialOptions.ts'
export type {
  MaterialSettings,
  MaterialsOption,
  ResponsiveOption,
  ResponsiveSetting,
  TemporalAntialiasingOption,
} from '../../sdk-core/src/contracts/materialOptions.ts'
export type { TemporalAntialiasingLevel } from '../../sdk-core/src/contracts/compilerAbi.ts'
export { resolveHlod } from '../../sdk-core/src/contracts/hlodOptions.ts'
export type {
  HlodExpert,
  HlodOptions,
  HlodPattern,
  HlodSimple,
} from '../../sdk-core/src/contracts/hlodOptions.ts'
export type { HlodBuilder, HlodLayer } from '../../sdk-core/src/contracts/compilerAbi.ts'
export type * from './wireForms.mts'
export type { NameMatch, NamePattern } from '../../sdk-core/src/contracts/nameMatch.ts'
export { createTerminalProgress, createBatchProgress } from './cli/progress.mts'
/**
 * Compiles a source model into the cache a page loads. Native is the production path: the host
 * supplies the executable explicitly or through the environment.
 * @param input - A folder with a `manifest.json` or one glTF/GLB, or a `.gltf`, `.glb`, `.fbx`, `.obj` file.
 * @param output - The cache folder; the source is never overwritten.
 * @param scope - `'slice'` streams the model in pages, `'full'` keeps it whole.
 * @param budget - How many triangles the cache may keep.
 * @param options - Where the page loads files from, and how the compiler runs.
 * @returns The manifest the compiler wrote, with what the run measured.
 */
export async function prepare(
  input: string,
  output: string,
  scope: AssetScope = DEFAULT_SCOPE,
  budget = DEFAULT_TRIANGLE_BUDGET,
  options?: PrepareOptions,
): Promise<CompilationResult> {
  const args = prepareArguments(
    { source: input, cache: output, scope, budget, ramBudgetMb: DEFAULT_RAM_BUDGET_MB },
    options,
    catalogueError,
  )
  const answer = await runCompiler<CompilationPointer | CompilerRefusal>(
    args,
    options ?? {},
    options?.onProgress,
  )
  const pointer = readyAnswer(answer, catalogueError)
  const folder = join(output, 'native', pointer.scope)
  const manifest = (await readCompiledManifest(pointer.url, (at) =>
    readFile(join(folder, at)),
  )) as unknown as CompilationResult
  return compilationResult(manifest, pointer)
}
/** How a node list runs: `prepare`'s options — the conversion and the assemblies read them —,
 *  none needing `resourceBaseUrl`. */
export type ListNodesOptions = ListOptionsOf<PrepareOptions>

/**
 * Lists the nodes of a source model as its compile publishes them, compiling nothing: any format
 * the compiler reads — glTF, FBX, USD, OBJ, `.blend` — converted as a compile converts it, each
 * node's rank (what a rule's `match.index` names), its name, its parent, whether it draws a mesh,
 * its mesh's and materials' names, its `extras` and the settings the job gives it (`CompiledNode`),
 * and the scene's roots.
 * @param input - As `prepare`'s.
 * @param cache - The cache folder a conversion writes under, as `prepare`'s; a temporary folder,
 *   removed after, when none is named.
 * @param options - How the compiler runs, and the options a conversion reads.
 * @returns The node list.
 */
export async function listNodes(
  input: string,
  cache?: string,
  options: ListNodesOptions = {},
): Promise<CompiledNodeList> {
  const folder = cache ?? (await mkdtemp(join(tmpdir(), 'trillion3d-nodes-')))
  try {
    const job = {
      source: input,
      cache: folder,
      scope: DEFAULT_SCOPE,
      budget: DEFAULT_TRIANGLE_BUDGET,
      ramBudgetMb: DEFAULT_RAM_BUDGET_MB,
    }
    const answer = await runCompiler<CompiledNodeList | CompilerRefusal>(
      listArguments(job, options, catalogueError),
      options,
      options.onProgress,
    )
    return readyAnswer(answer, catalogueError)
  } finally {
    if (cache === undefined) await rm(folder, { recursive: true, force: true })
  }
}
/**
 * Compiles many models in one compiler process. The compiler runs `workers` jobs at a time and
 * splits `ramBudgetMb` between them.
 * @param jobs - The models to compile, at least one; each names its `resourceBaseUrl`.
 * @param options - How many jobs run at once, the memory they share, and who hears the events.
 * @returns How each job ended: pointers only, nothing read back from disk.
 */
export async function prepareMany(
  jobs: BatchJob[],
  options: BatchOptions = {},
): Promise<BatchSummary> {
  if (!Array.isArray(jobs) || jobs.length === 0)
    throw compilerError('INVALID_BATCH', 'jobs must be a non-empty array')
  for (const job of jobs) {
    if (typeof job.resourceBaseUrl !== 'string' || !job.resourceBaseUrl)
      throw compilerError('INVALID_OPTIONS', `job ${job.id ?? '?'}: resourceBaseUrl is required`)
  }
  // Each job's HLOD, either form, and its temporal anti-aliasing options, as the compiler reads
  // them. A job whose options do not read is that job's refusal (`INVALID_OPTIONS`), as the
  // compiler refuses one, never the batch's: it is named as the compiler would name it.
  const refused: BatchOutcome[] = []
  const wired = jobs.flatMap((job, at) => {
    const id = job.id || `job-${at}`
    try {
      return [
        {
          ...job,
          id,
          ...(job.hlod == null ? {} : { hlod: resolveHlod(job.hlod) }),
          ...jobOptionFields(job),
        },
      ]
    } catch (error) {
      if (!(error instanceof TypeError)) throw error
      refused.push({ job: id, status: 'error', code: 'INVALID_OPTIONS', message: error.message })
      return []
    }
  })
  const summary: BatchSummary = wired.length
    ? await runBatch(wired, options)
    : { status: 'failed', completed: 0, failed: 0, cancelled: 0, jobs: [] }
  if (!refused.length) return summary
  return {
    status: summary.completed > 0 ? 'partial' : 'failed',
    completed: summary.completed,
    failed: summary.failed + refused.length,
    cancelled: summary.cancelled,
    jobs: [...summary.jobs, ...refused].sort((a, b) =>
      a.job < b.job ? -1 : a.job > b.job ? 1 : 0,
    ),
  }
}

/** Runs the batch of `jobs`, each in the compiler's form, in one compiler process. */
async function runBatch(jobs: object[], options: BatchOptions): Promise<BatchSummary> {
  const directory = await mkdtemp(join(tmpdir(), 'trillion3d-batch-'))
  try {
    const file = join(directory, 'jobs.json')
    await writeFile(
      file,
      JSON.stringify({
        workers: options.workers ?? 1,
        ramBudgetMb: options.ramBudgetMb,
        threads: options.threads,
        jobs,
      }),
    )
    const summary = await runCompiler<BatchSummary | CompilerRefusal>(
      ['--jobs', file],
      options,
      options.onEvent,
    )
    if (summary.status === 'error')
      throw compilerError(summary.code ?? 'INVALID_BATCH', summary.message)
    return summary
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}
/** Host-visible job lifecycle; abort forwards to the native subprocess. */
export async function createCompilationJob(
  id: string,
  input: string,
  output: string,
  options: CompilationJobOptions,
): Promise<CompilationJob> {
  const { createJob } = await import('../../sdk-core/src/runtime/jobs/jobs.ts')
  return createJob(
    id,
    ({ signal, progress }) =>
      prepare(
        input,
        output,
        options.scope ?? DEFAULT_SCOPE,
        options.triangleBudget ?? DEFAULT_TRIANGLE_BUDGET,
        {
          ...options,
          signal,
          onProgress: (event) => progress({ ...event, phase: event.phase ?? event.event }),
        },
      ),
    { signal: options.signal, telemetry: options.telemetry },
  )
}
