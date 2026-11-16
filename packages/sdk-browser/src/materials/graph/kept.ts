import type { MaterialGraph } from '../../../../sdk-core/src/world/material/graph/api.ts'
import { errorText } from '../../../../sdk-core/src/runtime/errorText.ts'
import { sayCompiled, sayRefusal } from './graphSaid.ts'
import type { CompileOptions } from './compile.ts'
import { compilerAbsent } from './graphCompiler.ts'

/**
 * WHAT COMPILING A GRAPH GAVE, KEPT: a pass compiles the graph a surface, a volume or a light function
 * wears once for each shape of the graph (a value written to a parameter compiles nothing again),
 * and keeps the answer — the program, or the refusal naming the node — for as long as the graph
 * lives. A refusal is named once by the frame (`takeGraphRefusals`) and its owner is drawn from its
 * parameters, as an owner with no graph is.
 */
export interface GraphRefusal {
  readonly error: string
}

/** The programs the compiler keeps at most, by options and text (`compileOnce.ts`). */
export const COMPILES_KEPT = 256

/** What a reading of a surface adds to the key of its program, each flag as the compile resolves it. */
export const readingKey = (
  reading: Required<
    Pick<CompileOptions, 'negativeEmissive' | 'lit' | 'translucent' | 'modelFromGraph'>
  >,
) => `${reading.negativeEmissive}|${reading.lit}|${reading.translucent}|${reading.modelFromGraph}`

/** The refusals made since they were last taken, once each (`takeGraphRefusals`). */
const refused: string[] = []

/** What a take of no refusal gives: the same empty list each frame, nothing made. */
const NONE: readonly string[] = Object.freeze([])

/** A graph a pass could not compile — whole, or its `output` alone, which a raster drops —: named
 *  with the others, and said of the material wearing `graph` where it is given (`sayRefusal`). */
export function refuseGraph(error: unknown, graph?: MaterialGraph, output: string | null = null) {
  refused.push(errorText(error))
  if (graph) sayRefusal(graph, error, output)
}

/** The refusals made since the last call: what the frame names once (`material-graph-refused`). */
export const takeGraphRefusals = (): readonly string[] =>
  refused.length ? refused.splice(0) : NONE

/** Whether `made` is a refusal. */
export const isRefusal = (made: unknown): made is GraphRefusal =>
  !!made && typeof made === 'object' && 'error' in made

const held = new WeakMap<MaterialGraph, Map<string, { shape: number; made: unknown }>>()

/**
 * What `make` compiles of `graph` under the name `key` (what it is compiled for: the pass, the
 * blend), made at the first ask and again only when the graph's shape changes — `make` is handed
 * the graph, so a pass that asks at each image passes one function it holds, making no closure —;
 * the refusal `make` threw, naming the node, where it does not compile — named with the others
 * (`refuseGraph`) unless `named` is false, the pass naming its own, and said of its material either
 * way (`sayRefusal`).
 * None while the material graph's compiler is absent (`compilerAbsent`: on its way, or its round
 * refused and the pause before the next running): nothing kept nor named, the owner drawn as one
 * with no graph until the round that lands compiles it — a family's refusal is never a graph's, and
 * what is kept is only ever a compile's answer. The one door every domain's compile goes through.
 */
export function compileKept<T>(
  graph: MaterialGraph,
  key: string,
  make: (graph: MaterialGraph) => T,
  named = true,
): T | GraphRefusal | undefined {
  let slots = held.get(graph)
  if (!slots) held.set(graph, (slots = new Map()))
  const last = slots.get(key)
  if (last?.shape === graph.shape) return last.made as T | GraphRefusal
  if (compilerAbsent()) return undefined
  let made: T | GraphRefusal
  try {
    made = make(graph)
  } catch (error) {
    made = { error: errorText(error) }
    slots.set(key, { shape: graph.shape, made })
    if (named) refused.push(made.error)
    sayRefusal(graph, error)
    return made
  }
  slots.set(key, { shape: graph.shape, made })
  sayCompiled(graph)
  return made
}
