import type { WgslDecl } from '../../../../math/src/wgsl/decl.ts'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import type { MaterialGraph } from '../../../../sdk-core/src/world/material/graph/api.ts'
import { flattenCalls } from '../../../../sdk-core/src/world/material/graph/flatten.ts'
import type { CompileOptions, CompiledGraph } from './compile.ts'
import { askedLast } from '../../../../math/src/sequence/askedLast.ts'
import { GraphCheck, type GraphProblem } from './graphCheck.ts'

/** A program kept, and the keys of the declarations its options name (`declKey`). */
type Kept = { readonly program: CompiledGraph; readonly decls: readonly string[] }

/** The programs kept, by options and text, the last asked last: past the bound, the one asked
 *  longest ago is compiled again at its next ask. A refusal is not kept: what asks a graph keeps
 *  its answer, refusal included, for the graph's shape (`compileKept`). */
const kept = new Map<string, Kept>()
/** The programs `kept` holds at most. */
export const COMPILES_KEPT = 256

/** The compiles made since the page opened: what proves a program shared (`compileOnce`). */
let compiles = 0

/** How many programs were compiled since the page opened.
 *  @internal */
export const graphCompiles = () => compiles

/** A declaration interned by its structure (`declKey`): that structure, the keys of its
 *  dependencies, and how many kept programs and interned declarations name it. */
type Interned = { readonly structure: string; readonly deps: readonly string[]; uses: number }

/** Each declaration's key, by the object: the fast path — a pass compiles with declarations made
 *  once, at its module's load (`SHADOW_COLOR_SAMPLE_WGSL`) —, read while its key is interned. */
const declKeys = new WeakMap<WgslDecl, string>()
/** The keys interned, and each key by its structure. */
const interned = new Map<string, Interned>()
const byStructure = new Map<string, string>()
let declared = 0

/** How many declarations are interned: as many as the programs kept name, with their dependencies.
 *  @internal */
export const internedDeclarations = () => interned.size

/** `key` named once more: by a program kept or a declaration interned. */
function hold(key: string) {
  const entry = interned.get(key)
  if (entry) entry.uses++
}

/** `key`, which nothing names any more, let go: the structure it stood for, and its dependencies
 *  with it where they are named by nothing else. */
function drop(key: string, entry: Interned) {
  interned.delete(key)
  byStructure.delete(entry.structure)
  for (const dep of entry.deps) release(dep)
}

/** `key` named once less. */
function release(key: string) {
  const entry = interned.get(key)
  if (entry && --entry.uses <= 0) drop(key, entry)
}

/**
 * The key of `decl`: its object's, while that key is interned; else the key of its structure — its
 * kind, name, default flag, dependencies by their keys and text —, made at its first ask (noted in
 * `fresh`). Two objects of one structure are one declaration: a pass that builds its declaration
 * at each call (`colorSampleWgsl(pool)` inside a build) finds the programs of the last, and an
 * object never stands for a structure another key took. A key is never given twice: one let go is
 * never another structure's.
 */
function declKey(decl: WgslDecl, fresh: string[]): string {
  const known = declKeys.get(decl)
  if (known !== undefined && interned.has(known)) return known
  const deps = decl.deps.map((dep) => declKey(dep, fresh))
  const structure = JSON.stringify([decl.kind, decl.name, decl.weak === true, deps, decl.text])
  let key = byStructure.get(structure)
  if (key === undefined) {
    key = `#${declared++}`
    byStructure.set(structure, key)
    interned.set(key, { structure, deps, uses: 0 })
    for (const dep of deps) hold(dep)
    fresh.push(key)
  }
  declKeys.set(decl, key)
  return key
}

/** Whether an option is a declaration (`sample`, `request`), keyed by its structure. */
const isDecl = (value: unknown): value is WgslDecl =>
  !!value && typeof value === 'object' && 'deps' in value && 'text' in value

/** The options as text, every one by name — one added to `CompileOptions` included —, a
 *  declaration by its key, listed in `decls`: what changes a compile changes the text. */
const optionsKey = (o: CompileOptions, decls: string[], fresh: string[]) =>
  JSON.stringify(
    Object.entries(o)
      .filter(([, value]) => value !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([name, value]) => {
        if (!isDecl(value)) return [name, value]
        const key = declKey(value, fresh)
        decls.push(key)
        return [name, key]
      }),
  )

/** `error` naming the node of the graph a node of its flattened graph stands for (`origin`). */
export function placedError(error: unknown, origin: readonly number[]) {
  if (!(error instanceof EngineError) || typeof error.details.node !== 'number') return error
  return new EngineError(error.code, error.message, {
    ...error.details,
    node: origin[error.details.node],
  })
}

/** A compile of a graph that calls no function (`compileFlat`). */
type Compile = (graph: MaterialGraph, options: CompileOptions) => CompiledGraph

/** `problem`, found in a flattened graph, as the refusal of the node of the graph it stands for
 *  (`origin`): the call, for a node of a function. */
const placedProblem = (problem: GraphProblem, origin: readonly number[]) =>
  new EngineError('INVALID_MATERIAL', problem.message, {
    node: origin[problem.node] ?? problem.node,
  })

/** `compile` of `graph`, its calls flattened first (`flattenCalls`), an error naming the node of
 *  the graph — the call, for a node of a function. In a check (`CompileOptions.check`), the
 *  flattened graph is checked apart and each of its refusals written to the check under that node,
 *  as `material.check` lists them. */
function compiled(graph: MaterialGraph, options: CompileOptions, compile: Compile) {
  compiles++
  if (!graph.functions.size) return compile(graph, options)
  const flat = flattenCalls(graph)
  const { check } = options
  const apart = check && new GraphCheck()
  try {
    return compile(flat.graph, apart ? { ...options, check: apart } : options)
  } catch (error) {
    throw placedError(error, flat.origin)
  } finally {
    for (const problem of apart?.problems ?? [])
      check!.found(placedProblem(problem, flat.origin), problem.output)
  }
}

/**
 * ONE COMPILE A PROGRAM: what `compile` gives of `graph` under `options`, kept by the program's
 * whole text (`graph.signature()`) and the options, so that every graph of one text — an instance
 * of a graph (`GraphInstance`), a copy, two materials wearing one graph — is compiled once. A
 * declaration among the options is read by its structure (`declKey`), so one built at each call is
 * the same; it is interned while a program kept names it, and let go with the last. A refusal is
 * thrown as it comes and kept by none here: the pass that asked keeps it for the graph's shape
 * (`compileKept`). A compile reads no value written to a parameter, which the host writes per graph
 * (`Slots.fill`): one compiled program serves each. A check (`material.check`) is compiled every
 * time and kept by none: what it finds is written to its own `GraphCheck` as it goes, which a kept
 * program would not write again.
 */
export function compileOnce(
  graph: MaterialGraph,
  options: CompileOptions,
  compile: Compile,
): CompiledGraph {
  // A check writes what it finds to its own object as the compile goes: never kept, never served.
  if (options.check) return compiled(graph, options, compile)
  const decls: string[] = [],
    fresh: string[] = []
  try {
    const key = `${optionsKey(options, decls, fresh)}\n${graph.signature()}`
    let held = kept.get(key)
    if (!held) {
      held = { program: compiled(graph, options, compile), decls }
      for (const decl of decls) hold(decl)
    }
    return askedLast(kept, key, held, COMPILES_KEPT, (_, gone) => {
      for (const decl of gone.decls) release(decl)
    }).program
  } finally {
    // What this ask interned and no program kept names — a refusal's — goes, the latest first.
    for (const key of fresh.reverse()) {
      const entry = interned.get(key)
      if (entry && !entry.uses) drop(key, entry)
    }
  }
}
