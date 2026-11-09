import { material as matter } from '../../../sdk-core/src/world/material/index.ts'
import type { MaterialGraph } from '../../../sdk-core/src/world/material/graph/api.ts'
import { families } from '../session/host/families.ts'
import type { GraphProblem } from '../materials/graph/graphCheck.ts'
import type { GraphCost } from '../materials/graph/graphCost.ts'
import type { GraphReadingOptions } from '../materials/graph/graphCode.ts'

export type { GraphProblem, GraphCost, GraphReadingOptions }
export type { GraphBlend } from '../../../sdk-core/src/world/material/graph/outputs.ts'
export type { GraphBudget, GraphStageCost } from '../materials/graph/graphCost.ts'

/** What the page's `material` family adds to the kinds and the graph of the matter: a graph
 *  checked and costed by the compiler the passes run, fetched on first use (`materialGraph`). */
export interface GraphCalls {
  /**
   * Every refusal compiling `graph` meets, as the pass of its domain compiles it (a surface for
   * `options`), each node once and in the order of the nodes: an input left unwired, a property, a
   * type error (`arithmetic between float3 and float2 is undefined`), a node its domain or its
   * output has no value for. The compile goes on past each refusal, so every node refused is named,
   * not only the first; a node that only reads a refused one is not. Empty where the graph
   * compiles: then a world draws it. Each refusal is the `INVALID_MATERIAL` error the compile raises, whose
   * `details.node` names the same node.
   * @param graph - The graph to check.
   * @param options - How a surface wearing it blends and whether it is lit.
   * @returns The refusals: `{ node, output, message }` each.
   */
  check(graph: MaterialGraph, options?: GraphReadingOptions): Promise<GraphProblem[]>
  /**
   * What `graph` costs compiled as the pass of its domain compiles it (a surface for `options`), as
   * the reference's material stats show it: the instructions and the texture reads of the stage
   * that places the vertices and of the stage that shades the pixels, the samplers and the textures
   * it takes against the most there may be.
   * @param graph - The graph to cost.
   * @param options - How a surface wearing it blends and whether it is lit.
   * @returns Its cost by stage and its samplers and textures.
   * @throws EngineError `INVALID_MATERIAL`, naming the node (`details.node`), where it does not
   *   compile (`check` lists every refusal).
   */
  cost(graph: MaterialGraph, options?: GraphReadingOptions): Promise<GraphCost>
}

/**
 * The `material` family of the page: the kinds and the graph of the matter (`world/material`), and
 * the check and the cost of a graph, whose compiler is fetched by the first of them.
 */
export const material: typeof matter & GraphCalls = {
  ...matter,
  check: async (graph, options = {}) =>
    (await families.materialGraph.load()).checkGraph(graph, options),
  cost: async (graph, options = {}) =>
    (await families.materialGraph.load()).costOfGraph(graph, options),
}
