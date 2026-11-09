import type { WgslDecl } from '../../../../math/src/wgsl/decl.ts'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import type { MaterialGraph } from '../../../../sdk-core/src/world/material/graph/api.ts'
import { flattenCalls } from '../../../../sdk-core/src/world/material/graph/flatten.ts'
import type { CompileOptions, CompiledGraph } from './compile.ts'
import { GraphCheck, type GraphProblem } from './graphCheck.ts'

/** What compiling a program gave: the compiled graph, or what it threw. */
type Made = { readonly compiled: CompiledGraph } | { readonly error: unknown }

/** The programs kept, by options and text, the last asked last: past the bound, the one asked
 *  longest ago is compiled again at its next ask. */
const kept = new Map<string, Made>()
const KEPT = 256

/** The compiles made since the page opened: what proves a program shared (`compileOnce`). */
let compiles = 0

/** How many programs were compiled since the page opened.
 *  @internal */
export const graphCompiles = () => compiles

/** Each declaration's key, and the structure each key stands for: two declarations of one name,
 *  one text and the same dependencies are one, whichever object holds them. */
const declKeys = new WeakMap<WgslDecl, string>()
const structures = new Map<string, string>()

function declKey(decl: WgslDecl): string {
  let key = declKeys.get(decl)
  if (key === undefined) {
    const structure = `${decl.kind} ${decl.name}\n${decl.text}\n${decl.deps.map(declKey).join()}`
    key = structures.get(structure)
    if (key === undefined) structures.set(structure, (key = `#${structures.size}`))
    declKeys.set(decl, key)
  }
  return key
}

/** Whether an option is a declaration (`sample`, `request`), keyed by its structure. */
const isDecl = (value: unknown): value is WgslDecl =>
  !!value && typeof value === 'object' && 'deps' in value && 'text' in value

/** The options as text, every one by name — one added to `CompileOptions` included —, a
 *  declaration by its key: what changes a compile changes the text. */
const optionsKey = (o: CompileOptions) =>
  JSON.stringify(
    Object.entries(o)
      .filter(([, value]) => value !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([name, value]) => [name, isDecl(value) ? declKey(value) : value]),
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

/** What compiling `graph` gives, or what it throws (`compiled`). */
function made(graph: MaterialGraph, options: CompileOptions, compile: Compile): Made {
  try {
    return { compiled: compiled(graph, options, compile) }
  } catch (error) {
    return { error }
  }
}

/**
 * ONE COMPILE A PROGRAM: what `compile` gives of `graph` under `options`, kept by the program's
 * whole text (`graph.signature()`) and the options, so that every graph of one text — an instance
 * of a graph (`GraphInstance`), a copy, two materials wearing one graph — is compiled once, the
 * refusal of one that does not compile thrown again unchanged. A compile reads no value written to
 * a parameter, which the host writes per graph (`Slots.fill`): one compiled program serves each.
 * A check (`material.check`) is compiled every time and kept by none: what it finds is written to
 * its own `GraphCheck` as it goes, which a kept program would not write again.
 */
export function compileOnce(
  graph: MaterialGraph,
  options: CompileOptions,
  compile: Compile,
): CompiledGraph {
  // A check writes what it finds to its own object as the compile goes: never kept, never served.
  if (options.check) return compiled(graph, options, compile)
  const key = `${optionsKey(options)}\n${graph.signature()}`
  let held = kept.get(key)
  if (held) kept.delete(key)
  else held = made(graph, options, compile)
  kept.set(key, held)
  if (kept.size > KEPT) kept.delete(kept.keys().next().value!)
  if ('error' in held) throw held.error
  return held.compiled
}
