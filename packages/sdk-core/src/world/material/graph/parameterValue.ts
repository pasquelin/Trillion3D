import type { CallGraph } from './calls.ts'
import type { GraphNode, ParameterValue } from './graph.ts'
import type { NodeKind } from './nodeSpecs.ts'

/** The default of each kind of node a parameter's name replaces the value of: a scalar's or a
 *  vector's number, a texture's own texture, a sparse volume's scene node. */
const DEFAULTS: Partial<Record<NodeKind, (node: GraphNode, graph: CallGraph) => unknown>> = {
  scalarParameter: (node) => node.props.value,
  vectorParameter: (node) => node.props.value,
  textureParameter: (node, graph) => graph.textures.get(node.id),
  textureSample: (node, graph) => graph.textures.get(node.id),
  sparseVolumeTextureParameter: (node) => node.props.source,
  sparseVolumeTextureSample: (node) => node.props.source,
}

/**
 * The default of the parameter `name` in `graph`: that of its first node of that name, the nodes
 * of the functions its calls run taken where the call stands (as the program writes them,
 * `flatten.ts`); none where no node is named so. A name given twice with two defaults is the
 * first's, as the reference keeps the first of a duplicated parameter.
 */
export function parameterDefault(graph: CallGraph, name: string): ParameterValue | undefined {
  for (const node of graph.nodes) {
    const called = node.kind === 'call' ? graph.functions.get(node.props.function as string) : null
    const value = called
      ? parameterDefault(called, name)
      : node.props.name === name
        ? DEFAULTS[node.kind]?.(node, graph)
        : undefined
    if (value !== undefined) return value as ParameterValue
  }
  return undefined
}
