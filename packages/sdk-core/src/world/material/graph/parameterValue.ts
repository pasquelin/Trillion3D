import type { CallGraph } from './calls.ts'
import type { ParameterValue } from './graph.ts'
import type { MaterialGraph } from './api.ts'

/** The kinds of node a parameter's name replaces the value of: a scalar's or a vector's number, a
 *  texture's own texture, a sparse volume's scene node — never a function's input nor a collection's
 *  parameter. */
const NAMED = /^(scalar|vector|texture|sparseVolumeTexture)(Parameter|Sample)$/

/**
 * The default of the parameter `name` in `graph`: that of its first node of that name, the nodes
 * of the functions its calls run taken where the call stands (as the program writes them,
 * `flatten.ts`); none where no node is named so. A name given twice with two defaults is the
 * first's, as the reference keeps the first of a duplicated parameter.
 */
function parameterDefault(graph: CallGraph, name: string): ParameterValue | undefined {
  for (const { kind, props, id } of graph.nodes) {
    const called = kind === 'call' && graph.functions.get(props.function as string)
    const value = called
      ? parameterDefault(called, name)
      : props.name === name && NAMED.test(kind)
        ? (props.value ?? graph.textures.get(id) ?? props.source)
        : undefined
    if (value !== undefined) return value as ParameterValue
  }
  return undefined
}

/**
 * The value the parameter `name` takes where `graph` is drawn (Unreal's `GetScalarParameterValue`,
 * `GetVectorParameterValue`, `GetTextureParameterValue`): the one written to it (`set`) — an
 * instance's own, else the nearest of its parents' —, else the default of its first node of that
 * name (`parameterDefault`); none for a name no parameter holds.
 */
export const parameterValue = (graph: MaterialGraph, name: string) =>
  graph.values.get(name) ?? parameterDefault(graph, name)
