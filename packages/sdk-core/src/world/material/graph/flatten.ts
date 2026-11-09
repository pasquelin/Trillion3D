import type { GraphNode, Pin } from './graph.ts'
import type { NodeKind, NodeProp } from './nodeSpecs.ts'
import type { CallGraph } from './calls.ts'
import { MaterialGraph } from './api.ts'
import type { ClosureNode, ClosureNodeInput } from './closures.ts'
import { graphError } from './valueType.ts'

/** A graph with its calls flattened, and the node of the graph each of its nodes stands for: the
 *  node itself, or the call whose function holds it. */
export interface FlatGraph {
  readonly graph: MaterialGraph
  readonly origin: readonly number[]
}

/** Where the nodes of a function a call runs are placed: the call's wires, by input name, and the
 *  node of the graph it stands for. */
interface Bound {
  readonly pins: Record<string, Pin>
  readonly at: number
}

/** The wires of `inputs` placed by `map`. */
const placedPins = (inputs: Record<string, Pin>, map: (pin: Pin) => Pin) =>
  Object.fromEntries(Object.entries(inputs).map(([name, pin]) => [name, map(pin)]))

/** What a function input of a called function reads (Unreal's `FunctionInput::Compile`): the
 *  call's wire, else its preview where it is a default, else nothing, refused once reached. */
function boundInput(node: GraphNode, inputs: Record<string, Pin>, bound: Bound) {
  const wired = bound.pins[node.props.name as string]
  if (wired) return { props: node.props, inputs: { preview: wired } }
  if (node.props.usePreviewValueAsDefault) return { props: node.props, inputs }
  return { props: { ...node.props, called: true }, inputs: {} }
}

/** Places the nodes of `source` in `flat`, each call replaced by the nodes of its function, and
 *  returns where each wire of `source` lands. */
function place(source: CallGraph, flat: MaterialGraph, origin: number[], bound?: Bound) {
  const placed: ((output: number) => Pin)[] = []
  const map = (pin: Pin) => placed[pin.node](pin.output)
  for (const node of source.nodes) {
    const at = bound?.at ?? node.id
    const inputs = placedPins(node.inputs, map)
    if (node.kind === 'call') {
      placed[node.id] = placeCall(source, flat, origin, node, { pins: inputs, at })
      continue
    }
    const made =
      node.kind === 'functionInput' && bound
        ? boundInput(node, inputs, bound)
        : { props: node.props, inputs }
    const pin = flat.addNode(
      node.kind as NodeKind,
      made.props as Record<string, NodeProp>,
      made.inputs,
      source.textures.get(node.id),
    )
    origin[pin.node] = at
    placed[node.id] = (output) => ({ node: pin.node, output })
  }
  return map
}

/** Places the function the call `node` runs, its inputs the call's wires; returns where each of
 *  the call's outputs lands. */
function placeCall(
  source: CallGraph,
  flat: MaterialGraph,
  origin: number[],
  node: GraphNode,
  bound: Bound,
) {
  const name = node.props.function as string
  const fn = source.functions.get(name)
  if (!fn)
    throw graphError(`a call runs '${name}', a function the graph does not hold`, {
      node: bound.at,
    })
  const names = fn.inputNames()
  for (const input of Object.keys(bound.pins))
    if (!names.includes(input))
      throw graphError(`function '${name}' has no input '${input}'`, { node: bound.at })
  // A call names the outputs its function had when it was made: the function may have more since.
  if ((node.props.outputs as number) > fn.results.length)
    throw graphError(
      `function '${name}' has ${fn.results.length} outputs, its call ${node.props.outputs}`,
      {
        node: bound.at,
      },
    )
  const inner = place(fn, flat, origin, bound)
  const outputs = fn.results.map(({ pin }) => inner(pin))
  return (output: number) => outputs[output]
}

/** The closure node `node` with its wires placed by `map`. */
function placedClosure(node: ClosureNode, map: (pin: Pin) => Pin): ClosureNodeInput {
  const rest = Object.fromEntries(
    Object.entries(node).filter(([key]) => key !== 'id'),
  ) as ClosureNodeInput
  if (rest.kind === 'slab') return { ...rest, attributes: placedPins(rest.attributes, map) }
  if (rest.kind === 'horizontal' && typeof rest.mix === 'object')
    return { ...rest, mix: map(rest.mix) }
  if (rest.kind === 'weight' && typeof rest.weight === 'object')
    return { ...rest, weight: map(rest.weight) }
  return rest
}

/**
 * `graph` WITH ITS CALLS FLATTENED (`calls.ts`): a graph of the same domain whose nodes are the
 * graph's, each call replaced by the nodes of the function it runs — its function inputs reading
 * the call's wires, the wires of its outputs those of the function's —, at any depth, and whose
 * outputs and closures are the graph's. What compiling a graph that calls functions compiles: one
 * program, the function's nodes written in place of each call.
 */
export function flattenCalls(graph: CallGraph): FlatGraph {
  const { graph: flat, origin, map } = flattenNodes(graph)
  for (const [name, pin] of Object.entries(graph.outputs)) flat.output(name, map(pin))
  if (graph.closureRoot !== undefined) {
    for (const node of graph.closureNodes) flat.addClosureNode(placedClosure(node, map))
    flat.setClosureRoot(graph.closureRoot)
  }
  return { graph: flat, origin }
}

/** The nodes of `graph` with its calls flattened, in a graph of `domain` with no output, and where
 *  each wire of `graph` lands in it (`map`). */
export function flattenNodes(graph: CallGraph, domain = graph.domain) {
  const flat = new MaterialGraph(domain)
  const origin: number[] = []
  const map = place(graph, flat, origin)
  return { graph: flat, origin, map }
}

/** Whether `graph` holds a node of `kind`, in the functions it calls among them. */
export const holdsNode = (graph: CallGraph, kind: NodeKind): boolean =>
  graph.nodes.some((node) => node.kind === kind) ||
  [...graph.functions.values()].some((fn) => holdsNode(fn, kind))
