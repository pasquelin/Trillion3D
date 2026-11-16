import type { GraphStore } from './graph.ts'

/**
 *  Its outputs take the
 *  place of the factors those colours would tint. */
export const graphReadsVertexColor = (graph: Pick<GraphStore, 'nodes'> | undefined) =>
  !!graph?.nodes.some((node) => node.kind === 'vertexColor')
