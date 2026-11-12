import type { MaterialGraph } from '../../../../sdk-core/src/world/material/graph/api.ts'
import { graphWearer } from '../../../../sdk-core/src/world/material/material.ts'
import { errorText } from '../../../../sdk-core/src/runtime/errorText.ts'
import { createListeners } from '../../../../sdk-core/src/runtime/listeners.ts'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { log } from '../../diagnostic/events/log.ts'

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

/** The refusals made since they were last taken, once each (`takeGraphRefusals`). */
const refused: string[] = []

/** What a take of no refusal gives: the same empty list each frame, nothing made. */
const NONE: readonly string[] = Object.freeze([])

/**
 * Who hears what the engine says of a material's graph (`sayRefusal`): its refusal — the material's
 * name, the checker's words, the node refused (null where none is) —, or, `reason` null, that it
 * compiles again. The worlds open hear it (`worldDiagnostic`), each saying it on its channel.
 */
export const graphRefusalListeners =
  createListeners<[material: string, reason: string | null, node: number | null]>()

/** What was said of each material (or graph no material wears): the program its refusals were
 *  said for, and their words. */
const said = new WeakMap<object, { program: string; reasons: Set<string> }>()

/** The name a refusal gives the material wearing `graph` (`graphWearer`). */
function wearerName(graph: MaterialGraph) {
  const material = graphWearer(graph)
  if (!material) return '(a graph no material wears)'
  return (material.name as string | undefined) || `(unnamed ${material.kind})`
}

/** The node an error names, null where it names none. */
const nodeOf = (error: unknown) =>
  error instanceof EngineError && typeof error.details.node === 'number' ? error.details.node : null

/**
 * Says the refusal `error` of `graph` on the console and to the worlds (`graphRefusalListeners`),
 * once for its material, its program and its words: a copy of the material, another pass reading the
 * same program, a frame after, say nothing more; another program, or other words, are said.
 */
function sayRefusal(graph: MaterialGraph, error: unknown) {
  const key = graphWearer(graph) ?? graph
  const program = graph.signature()
  let told = said.get(key)
  if (!told || told.program !== program) {
    told = { program, reasons: new Set<string>() }
    said.set(key, told)
  }
  const reason = errorText(error)
  if (told.reasons.has(reason)) return
  told.reasons.add(reason)
  const material = wearerName(graph)
  const node = nodeOf(error)
  const at = node === null ? '' : ` at node ${node}`
  log.warn(
    `Material "${material}" is drawn from its parameters: its graph was refused${at}: ${reason}`,
  )
  graphRefusalListeners.emit(material, reason, node)
}

/** Forgets the refusals said of the material wearing `graph` once another program of it compiles,
 *  and says it compiles again: a refusal after is said anew. */
function sayCompiled(graph: MaterialGraph) {
  const key = graphWearer(graph) ?? graph
  const told = said.get(key)
  if (!told || told.program === graph.signature()) return
  said.delete(key)
  graphRefusalListeners.emit(wearerName(graph), null, null)
}

/** A graph a pass could not compile: named with the others, and said of the material wearing
 *  `graph` where it is given (`sayRefusal`). */
export function refuseGraph(error: unknown, graph?: MaterialGraph) {
  refused.push(errorText(error))
  if (graph) sayRefusal(graph, error)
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
 * blend), made at the first ask and again only when the graph's shape changes; the refusal `make`
 * threw, naming the node, where it does not compile — named with the others (`refuseGraph`) unless
 * `named` is false, the pass naming its own, and said of its material either way (`sayRefusal`).
 */
export function compileKept<T>(
  graph: MaterialGraph,
  key: string,
  make: () => T,
  named = true,
): T | GraphRefusal {
  let slots = held.get(graph)
  if (!slots) held.set(graph, (slots = new Map()))
  const last = slots.get(key)
  if (last?.shape === graph.shape) return last.made as T | GraphRefusal
  let made: T | GraphRefusal
  try {
    made = make()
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
