import type { GraphNode } from '../../../../sdk-core/src/world/material/graph/graph.ts'
import type { NodeKind } from '../../../../sdk-core/src/world/material/graph/nodeSpecs.ts'
import { collectionSlot } from '../../../../sdk-core/src/world/material/graph/collections.ts'
import { FUNCTION_INPUT_TYPES } from '../../../../sdk-core/src/world/material/graph/functions.ts'
import {
  describeType,
  graphError,
  widthOf,
  type ValueType,
} from '../../../../sdk-core/src/world/material/graph/valueType.ts'
import { constantOf, forceCast, type Value } from './value.ts'
import type { State } from './state.ts'

/**
 * An input of a material function, in a graph its calls were flattened into (`flatten.ts`): the
 * value wired to its preview — the call's wire, where a call runs the function — or its preview
 * value, cast to its type as Unreal's `ValidCast` does: a scalar repeated, a wider vector cut, a
 * narrower one refused. A call that wires nothing to an input that takes no default is refused once
 * the input is reached (`Missing function input`), a texture input with nothing wired always.
 */
function functionInput(s: State, n: GraphNode): Value {
  const { name, type, value, called } = n.props as {
    name: string
    type: ValueType
    value: number[]
    called: boolean
  }
  if (!(FUNCTION_INPUT_TYPES as readonly string[]).includes(type))
    throw graphError(`a function input has no type '${String(type)}'`, { node: n.id })
  if (called) throw graphError(`Missing function input '${name}'`, { node: n.id })
  const wired = s.input(n, 'preview')
  if (type === 'texture') {
    if (!wired)
      throw graphError(`Missing Preview connection for function input '${name}'`, { node: n.id })
    if (wired.type !== 'texture')
      throw graphError(`function input '${name}' takes a texture`, { node: n.id })
    return wired
  }
  const width = widthOf(type)
  if (!wired) return constantOf(type, value.slice(0, width))
  const from = widthOf(wired.type)
  if (from > 1 && from < width)
    throw graphError(
      `cannot cast from smaller type ${describeType(wired.type)} to larger ${describeType(type)}`,
      { node: n.id },
    )
  return forceCast(wired, type)
}

/** A parameter of a parameter collection: the slot of the value the graph takes under the
 *  collection's name (`collectionSlot`), a scalar or a vector as the node holds it. */
function collectionParameter(s: State, n: GraphNode): Value {
  const { collection, name, value } = n.props as {
    collection: string
    name: string
    value: number[]
  }
  if (!collection || !name)
    throw graphError('collectionParameter names a collection and a parameter', { node: n.id })
  const scalar = value.length === 1
  const at = s.slots.vector(collectionSlot(collection, name), scalar, value)
  return scalar ? { type: 'flex', code: `g.v[${at}].x` } : { type: 'f4', code: `g.v[${at}]` }
}

/** The nodes of functions and collections, by kind. */
export const FUNCTION_HANDLERS: Partial<Record<NodeKind, (s: State, n: GraphNode) => Value>> = {
  functionInput,
  collectionParameter,
}
