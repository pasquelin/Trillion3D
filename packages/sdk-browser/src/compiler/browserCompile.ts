/**
 * The model compiler in the page: the native compiler (`trillion3d-compiler`) built for
 * WebAssembly, run in workers (`compilerHostWorker.ts`), with the very options, events and answer
 * of `prepare` — its command line, its streams, its outcome and its result made by the same code
 * as the Node adapter's (`compilerRun.ts`) —, its HLOD baked on the page's GPU. It reads the
 * sources it is handed and returns the cache folder it wrote, file by file, which
 * `world.scene.load(compiled)` reads from memory, no server asked, and which a page may hand back
 * to the next compilation of the same model, which then keeps what did not change. Its run is a family (`pageCompile.ts`), fetched by
 * the first compilation: a page that compiles nothing downloads none of it.
 */
import type { AssetScope } from '../../../sdk-core/src/contracts/base.ts'
import type {
  CompilationResult,
  CompiledNodeList,
  PrepareOptions,
} from '../../../sdk-core/src/contracts/compilerJob.ts'
import type { ListOptionsOf } from '../../../sdk-core/src/runtime/compilerRun.ts'
import { families } from '../session/host/families.ts'

/** The memory a compilation in the page may use by default, in MB: under the 4 GiB a WebAssembly
 *  module addresses, with room for its code, stacks and the files it holds. */
export const BROWSER_RAM_BUDGET_MB = 3072

/** A model's sources: every file it reads by its path from the model's folder, and the one to
 *  compile among them (a glTF's buffers and images, an OBJ's library, lie beside it). */
export interface BrowserSource {
  /** The files the model reads, each by its path from the model's folder. */
  files: ReadonlyMap<string, Uint8Array>
  /** The path, among `files`, of the file to compile. */
  main: string
}

/** How `prepareInBrowser` compiles a model: `prepare`'s options, and what the page holds. */
export interface BrowserPrepareOptions extends Omit<
  PrepareOptions,
  'executable' | 'threads' | 'ramBudgetMb'
> {
  /** Threads the compiler may use, each a worker, at most `MAX_THREADS`; left out, the page's
   *  cores, at most `MAX_THREADS`. */
  threads?: number
  /** Memory the compiler may use, in MB, at most `MAX_WASM_RAM_BUDGET_MB`; left out,
   *  `BROWSER_RAM_BUDGET_MB`. Its memory ends there, with the room no budget counts: a job that
   *  needs more stops, `COMPILER_MEMORY`. */
  ramBudgetMb?: number
  /** Full or streamed. @defaultValue "slice" */
  scope?: AssetScope
  /** Triangles the model keeps. @defaultValue 150000 */
  triangleBudget?: number
  /** The folder a previous compilation of the model returned: what did not change is kept. */
  cache?: ReadonlyMap<string, Uint8Array>
  /** Stops the compilation, as a cancel line stops the native one. */
  signal?: AbortSignal
  /** Where the compiler's module is; left out, the module beside this one. */
  compilerModule?: string | URL
}

/** What `prepareInBrowser` returns: `prepare`'s result, and the cache folder, file by file. */
export type BrowserCompilation = CompilationResult & {
  /** The compiled folder, file by file, by path from its root. */
  files: Map<string, Uint8Array>
}

/**
 * Compiles the model `source` in the page, as `prepare` compiles it on a machine.
 * @param source - The model's files and the one to compile.
 * @param options - `prepare`'s options; `resourceBaseUrl` is required.
 * @returns `prepare`'s result and the compiled folder, file by file, by path from its root.
 * @throws EngineError with the compiler's code when it refuses or fails the job, `CANCELLED` once
 *   `signal` stopped it, `COMPILER_MEMORY` once it spent the memory `ramBudgetMb` gives it,
 *   `MEMORY_REFUSED` where the browser refused it its memory.
 */
export async function prepareInBrowser(
  source: BrowserSource,
  options: BrowserPrepareOptions,
): Promise<BrowserCompilation> {
  return (await families.browserCompiler.load()).prepareInPage(source, options)
}

/** How a node list runs in the page: `prepareInBrowser`'s options — the conversion and the
 *  assemblies read them —, none needing `resourceBaseUrl`. */
export type BrowserListOptions = ListOptionsOf<BrowserPrepareOptions>

/**
 * Lists the nodes of the model `source` in the page as its compile publishes them, compiling
 * nothing, as `listNodes` lists them on a machine: any format the compiler reads converted as a
 * compile converts it, each node's rank (what a rule's `match.index` names), its name, its parent,
 * whether it draws a mesh, its mesh's and materials' names, its `extras` and the settings the job
 * gives it (`CompiledNode`), and the scene's roots.
 * @param source - The model's files and the one to list.
 * @param options - How the compiler runs, and the options a conversion reads.
 * @returns The node list, and the cache folder file by file: a conversion's scene lies in it, which
 *   the model's `prepareInBrowser` handed it as `cache` converts no more.
 * @throws EngineError with the compiler's code when it refuses the source, `CANCELLED` once
 *   `signal` stopped it, `COMPILER_MEMORY` or `MEMORY_REFUSED` as `prepareInBrowser`.
 */
export async function listNodesInBrowser(
  source: BrowserSource,
  options: BrowserListOptions = {},
): Promise<CompiledNodeList & Pick<BrowserCompilation, 'files'>> {
  return (await families.browserCompiler.load()).listNodesInPage(source, options)
}
