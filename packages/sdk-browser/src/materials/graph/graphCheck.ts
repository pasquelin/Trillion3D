import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import type { MaterialGraph } from '../../../../sdk-core/src/world/material/graph/api.ts'
import {
  GRAPH_OUTPUTS,
  type GraphOutput,
} from '../../../../sdk-core/src/world/material/graph/outputs.ts'
import { validateNode } from '../../../../sdk-core/src/world/material/graph/validate.ts'

/** A problem a check finds in a graph (`material.check`): the node refused, the output compiled
 *  when it was found, and the engine's words. */
export interface GraphProblem {
  /** The rank of the node refused (`GraphNode.id`): the node whose own compile fails, never one
   *  that only reads it. */
  readonly node: number
  /** The output being compiled when the node was refused; none for a node refused for itself (an
   *  input left unwired, a property, a texture it lacks), by the closure tree's wiring, or in a
   *  function a closure tree adds. */
  readonly output?: GraphOutput
  /** The refusal's message, as the `INVALID_MATERIAL` error the compile raises gives it. */
  readonly message: string
}

/** Whether `error` is a refusal of a graph (`INVALID_MATERIAL`), not a failure of the engine. */
export const isGraphError = (error: unknown): error is EngineError =>
  error instanceof EngineError && error.code === 'INVALID_MATERIAL'

/** `error` naming `node` where it names none: a refusal raised while a node compiles is that
 *  node's, as the reference names the expression on top of its stack
 *  (`FHLSLMaterialTranslator::Error`, `HLSLMaterialTranslator.cpp`). */
export function namedAt(error: unknown, node: number) {
  if (isGraphError(error) && typeof error.details.node !== 'number') error.details.node = node
  return error
}

/**
 * A CHECK OF A GRAPH, the compile run to its end however many nodes it refuses
 * (`CompileOptions.check`): each refusal is written here once — a node and its words, as the
 * reference writes each failing expression once (`FHLSLMaterialTranslator::Error`) —, a node the
 * validation refused is not compiled (what reads it is refused by it, silently), and an output
 * that does not compile takes its fallback, so that the next is compiled too. A failure that is not
 * a refusal of the graph is the engine's, and thrown.
 */
export class GraphCheck {
  /** The refusals found, in the order the compile met them. */
  readonly problems: GraphProblem[] = []
  /** The validation's refusal of each node it refused, by rank. */
  private readonly refused = new Map<number, EngineError>()
  private readonly seen = new Set<string>()

  /** Validates each node of `graph` (`validateNode`, the compile's own validator), noting each
   *  refusal. */
  validate(graph: MaterialGraph) {
    for (const node of graph.nodes)
      try {
        validateNode(graph, node)
      } catch (error) {
        this.found(namedAt(error, node.id))
        this.refused.set(node.id, error as EngineError)
      }
  }

  /** The validation's refusal of the node `node`, none for a node it passed. */
  refusalOf(node: number) {
    return this.refused.get(node)
  }

  /** Notes `error`, a refusal naming its node, found compiling `output`, once for each node and
   *  words; throws any other error. */
  found(error: unknown, output?: string) {
    if (!isGraphError(error) || typeof error.details.node !== 'number') throw error
    const { node } = error.details
    const key = `${node}\n${error.message}`
    if (this.seen.has(key)) return
    this.seen.add(key)
    const named = output !== undefined && Object.hasOwn(GRAPH_OUTPUTS, output)
    this.problems.push({
      node,
      ...(named && { output: output as GraphOutput }),
      message: error.message,
    })
  }
}

/**
 * What `make` compiles of the output `output`, wired from the node `node`: a refusal names that
 * node where it names none (a cast to the output's type is the output's wire's); in a check it is
 * noted and the output takes `fallback`, so that the compile goes on.
 */
export function guarded<T>(
  check: GraphCheck | undefined,
  output: string,
  node: number,
  make: () => T,
  fallback: () => T,
): T {
  try {
    return make()
  } catch (error) {
    namedAt(error, node)
    if (!check) throw error
    check.found(error, output)
    return fallback()
  }
}
