import type { CallGraph } from './calls.ts'
import type { GraphNode, ParameterValue } from './graph.ts'
import type { MaterialGraph } from './api.ts'
import { graphError } from './valueType.ts'

/** The kinds of node a parameter's name replaces the value of: a scalar's or a vector's number, a
 *  texture's own texture, a sparse volume's scene node — never a function's input nor a collection's
 *  parameter. */
const NAMED = /^(scalar|vector|texture|sparseVolumeTexture)(Parameter|Sample)$/

/**
 * What `read` gives of the first node of `graph` named `name` among the kinds a name replaces the
 * value of (`NAMED`) that gives anything, the nodes of the functions its calls run taken where the
 * call stands (as the program writes them, `flatten.ts`); none where none does. A name given twice
 * is the first's, as the reference keeps the first of a duplicated parameter.
 */
function firstNamed<T>(
  graph: CallGraph,
  name: string,
  read: (node: GraphNode, graph: CallGraph) => T | undefined,
): T | undefined {
  for (const node of graph.nodes) {
    const called = node.kind === 'call' && graph.functions.get(node.props.function as string)
    const found = called
      ? firstNamed(called, name, read)
      : node.props.name === name && NAMED.test(node.kind)
        ? read(node, graph)
        : undefined
    if (found !== undefined) return found
  }
  return undefined
}

/** A node's default: its number or numbers, its texture, or the scene node its volume cites. */
const defaultOf = ({ props, id }: GraphNode, graph: CallGraph) =>
  (props.value ?? graph.textures.get(id) ?? props.source) as ParameterValue | undefined

/** The numbers a vector parameter's node holds; none for a node of another kind. */
const vectorCount = ({ kind, props }: GraphNode) =>
  kind === 'vectorParameter' ? (props.value as readonly number[]).length : undefined

/** How a refusal counts `value`. */
const countOf = (value: ParameterValue) =>
  typeof value === 'number' ? 'one number' : Array.isArray(value) ? `${value.length}` : 'a texture'

/**
 * Refuses a value written to the vector parameter `name` of `graph` that is not as many numbers as
 * its first node holds — another count, a number, a texture —, naming the parameter: a vector
 * parameter is as wide as its numbers, and a write neither cuts nor completes it. A name no vector
 * parameter holds takes its value as it is (a scalar's, a texture's, a collection's).
 */
export function assertParameterValue(graph: CallGraph, name: string, value: ParameterValue) {
  const count = firstNamed(graph, name, vectorCount)
  if (count === undefined || (Array.isArray(value) && value.length === count)) return
  throw graphError(`parameter '${name}' takes ${count} numbers, not ${countOf(value)}`, { name })
}

/**
 * The value the parameter `name` takes where `graph` is drawn (Unreal's `GetScalarParameterValue`,
 * `GetVectorParameterValue`, `GetTextureParameterValue`): the one written to it (`set`) — an
 * instance's own, else the nearest of its parents' —, else the default of its first node of that
 * name (`firstNamed`); none for a name no parameter holds.
 */
export const parameterValue = (graph: MaterialGraph, name: string) =>
  graph.values.get(name) ?? firstNamed(graph, name, defaultOf)
