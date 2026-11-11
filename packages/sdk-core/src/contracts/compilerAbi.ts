/**
 * What the compiler and the runtime both state, written once and printed into the compiler's
 * Rust (`scripts/build/shared-rules/abi.ts`, `packages/asset-compiler-rust/src/shared_math/abi.rs`): the
 * one declaration of a compile job's fields, their defaults and their bounds, which the options
 * schema, the SDK's command line and `prepare` read too. The job's own fields are here; the rest
 * is in the modules this one re-exports, so that one path names every part of the ABI:
 * - `hlodAbi.ts`, `hlodApproximationAbi.ts` and `hlodLayerAbi.ts`: the HLOD;
 * - `materialAbi.ts`: the temporal anti-aliasing, the responsive and voxelized objects, the
 *   materials by name; `graphBakeAbi.ts`: a material's graph as the job names it and as its host
 *   translates it;
 * - `partitionAbi.ts`: the partition's main grid;
 * - `meshBuildAbi.ts`: how each mesh is built;
 * - `objectAbi.ts`: each object's settings.
 */

export * from './hlodAbi.ts'
export * from './hlodApproximationAbi.ts'
export * from './hlodLayerAbi.ts'
export * from './materialAbi.ts'
export * from './graphBakeAbi.ts'
export * from './distanceFieldAbi.ts'
export * from './meshBuildAbi.ts'
export * from './meshCardsAbi.ts'
export * from './objectAbi.ts'
export * from './partitionAbi.ts'
export * from './rayTracingAbi.ts'

/** The flag naming the file that holds a job's command line, a JSON array of its arguments, in
 *  place of the command line itself: a job's options grow with what they name — a material graph's
 *  translation carries its WGSL — past what a system lets a command line hold (32,767 characters
 *  on Windows, 128 KiB an argument on Linux), so a host hands them over in a file, as a batch's
 *  jobs are (`--jobs`). */
export const ARGUMENTS_FILE_OPTION = '--args'
/** The flag before a job's command line that lists its source's nodes rather than compiling it:
 *  the scene the compile would publish, each node's rank, name, parent, whether it draws a mesh,
 *  its mesh's and materials' names, its `extras` and the settings the job gives it (`listNodes`,
 *  `CompiledNode`), the ranks a rule's `match.index` names. */
export const LIST_NODES_OPTION = '--list-nodes'
/** The flag before a job's command line that fits its source's ragdoll rather than compiling it:
 *  the compile's own fit with the job's `ragdoll` settings (`ragdoll.refit`); written
 *  `--fit-ragdoll=[12,40]`, the bones of those node ranks made parts too, whatever their size or
 *  their name (`ragdoll.fitPart`, Unreal's editor adding a body to a bone). */
export const FIT_RAGDOLL_OPTION = '--fit-ragdoll'
/** The triangle budget a compilation keeps when none is named. */
export const DEFAULT_TRIANGLE_BUDGET = 150000
/** The most threads one job may use. */
export const MAX_THREADS = 64
/** The memory the compiler may use, in MB, when none is named: room for the widest HLOD actor,
 *  which runs alone (`hlod/chain`). */
export const DEFAULT_RAM_BUDGET_MB = 4096
/** The least memory one job needs to decode the smallest scene, in MB. */
export const MIN_RAM_BUDGET_MB = 64
/** The most memory a job of the compiler built for WebAssembly may be given, in MB: the 4 GiB a
 *  32-bit module addresses (`build-compiler-wasm.ts`) less room for what no budget counts — its
 *  code's data, its threads' stacks — so a job past what it planned is refused, never trapped. */
export const MAX_WASM_RAM_BUDGET_MB = 3584
/** How meshes are simplified when nothing is named: the coarser levels above the exact clusters,
 *  so a cache draws fewer triangles at distance. A plain constant, so a bundle that reads none of
 *  the job's schema keeps none of it (a member read of the list would). */
export const DEFAULT_SIMPLIFICATION = 'qem-endpoints'
/** How meshes may be simplified; the first is the default (`DEFAULT_SIMPLIFICATION`), `none` keeps
 *  the exact clusters alone, every one a root. */
export const SIMPLIFICATIONS = [DEFAULT_SIMPLIFICATION, 'none'] as const
/** How meshes are simplified, one of `SIMPLIFICATIONS`. */
export type Simplification = (typeof SIMPLIFICATIONS)[number]
/**
 * The fields of one compile job, as a batch file and the options schema name them, in the order
 * the compiler's command line takes them. Its short forms leave out `simplification` (seven
 * values), then `threads` and `ramBudgetMb` too (five).
 */
export const JOB_FIELDS = [
  'source',
  'cache',
  'scope',
  'triangleBudget',
  'threads',
  'ramBudgetMb',
  'resourceBaseUrl',
  'simplification',
] as const
/** One field of a compile job. */
export type JobField = (typeof JOB_FIELDS)[number]
