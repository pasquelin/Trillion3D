import type { GraphStore } from './graph.ts'

/** Whether `graph` holds a vertex colour node: its surface then carries its geometry's colours
 *  wherever it has some, whatever its material's `vertexColors` says, as the reference's
 *  `VertexColor` node reads them (`session/world/materials/materials.ts`). Its outputs take the
 *  place of the factors those colours would tint. */
export const graphReadsVertexColor = (graph: Pick<GraphStore, 'nodes'> | undefined) =>
  !!graph?.nodes.some((node) => node.kind === 'vertexColor')
