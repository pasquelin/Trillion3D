import { EngineError } from '../../../contracts/cache.ts'
import type { GraphNode, Pin } from './graph.ts'
import { CallGraph } from './calls.ts'
import { graphError } from './valueType.ts'

/** The type a function input is cast to (Unreal's `EFunctionInputType`): one to four numbers, or a
 *  texture object. */
export type FunctionInputType = 'f1' | 'f2' | 'f3' | 'f4' | 'texture'

/** The types a function input may take. */
export const FUNCTION_INPUT_TYPES: readonly FunctionInputType[] = [
  'f1',
  'f2',
  'f3',
  'f4',
  'texture',
]

/** How a function input reads where a call wires nothing to it, or the function is previewed. */
export interface FunctionInputOptions {
  /** The type the value is cast to: a wider vector is cut, a scalar repeated; `'f3'` by default. */
  readonly type?: FunctionInputType
  /** The value it reads where nothing is wired to `preview` (Unreal's `PreviewValue`): one to four
   *  numbers, zeros by default. A texture input has none: it needs a wire. */
  readonly value?: readonly number[]
  /** The wire it reads where the function is previewed, or called with nothing wired to it. */
  readonly preview?: Pin
  /** Whether a call that wires nothing to it reads the preview (`value` or `preview`): otherwise
   *  such a call is refused once the input is reached (`Missing function input`). */
  readonly usePreviewValueAsDefault?: boolean
}

/** A material function as a saved world holds it. */
export interface FunctionData {
  readonly name: string
  readonly nodes: readonly GraphNode[]
  /** Its outputs in the order a call gives them, each a name and the wire it returns. */
  readonly outputs: readonly (readonly [string, Pin])[]
  readonly functions?: Readonly<Record<string, FunctionData>>
}

/** An output of a function: its name and the wire it returns. */
export interface FunctionOutput {
  readonly name: string
  readonly pin: Pin
}

/**
 * A MATERIAL FUNCTION (Unreal's Material Function): a named sub-graph whose inputs
 * (`functionInput`) and outputs (`output`) are named, called from any graph
 * (`graph.call(fn, inputs)`), one function shared by every graph that calls it — a write to it is a
 * write of their programs. Its nodes are those of a graph, its calls of other functions among
 * them; it has no domain of its own: its nodes are compiled in the domain of the graph that calls
 * it, as written in place of the call (`flatten.ts`). Previewed alone, its inputs read their
 * previews.
 */
export class MaterialFunction extends CallGraph {
  /** Always `true`: tells a function apart from a graph. */
  readonly isMaterialFunction = true as const
  /** The name its calls name it by. */
  readonly name: string
  /** Its outputs, in the order a call gives them. */
  readonly results: FunctionOutput[] = []
  private listed: { shape: number; text: string } | undefined

  constructor(name: string) {
    super('surface')
    if (typeof name !== 'string' || !name) throw graphError('a material function needs a name')
    this.name = name
  }

  /** An input of the function named `name` (Unreal's Function Input): what a call wires to it,
   *  cast to its type, or its preview (`FunctionInputOptions`). */
  functionInput(name: string, options: FunctionInputOptions = {}) {
    const node = this.nodes.length
    if (typeof name !== 'string' || !name)
      throw graphError('a function input needs a name', { node })
    if (this.inputNames().includes(name))
      throw graphError(`function '${this.name}' has two inputs named '${name}'`, {
        node,
        input: name,
      })
    const type = options.type ?? 'f3'
    if (!FUNCTION_INPUT_TYPES.includes(type))
      throw graphError(`a function input has no type '${String(type)}'`, { node, input: name })
    const given = options.value ?? []
    if (given.length > 4) throw graphError('a function input holds up to four numbers', { node })
    const value = [0, 1, 2, 3].map((at) => given[at] ?? 0)
    const usePreviewValueAsDefault = options.usePreviewValueAsDefault === true
    const inputs: Record<string, Pin> = options.preview ? { preview: options.preview } : {}
    return this.addNode('functionInput', { name, type, value, usePreviewValueAsDefault }, inputs)
  }

  /** Makes `pin` the output `name`: a new name is the last output, an output named again keeps
   *  its place. */
  override output(name: string, pin: Pin) {
    if (typeof name !== 'string' || !name) throw graphError('a function output needs a name')
    this.assertPin(pin)
    const made = { name, pin: { node: pin.node, output: pin.output } }
    const at = this.results.findIndex((result) => result.name === name)
    if (at < 0) this.results.push(made)
    else this.results[at] = made
    this.shape++
    this.changed()
  }

  /** The names of its inputs, in the order they were made. */
  inputNames() {
    return this.nodes
      .filter((node) => node.kind === 'functionInput')
      .map((node) => node.props.name as string)
  }

  /** The names of its outputs, in the order a call gives them. */
  outputNames() {
    return this.results.map((result) => result.name)
  }

  /** A function reads no collection by itself: the graphs that call it do. */
  protected override followCollections() {}

  /** The program as text (`CallGraph.signature`), with its name and its outputs. */
  override signature(): string {
    if (this.listed?.shape !== this.shape)
      this.listed = {
        shape: this.shape,
        text: `${super.signature()}|${JSON.stringify([this.name, this.results])}`,
      }
    return this.listed.text
  }

  /** The function as a saved world holds it; one holding a texture is refused, as a graph is. */
  toJSON(): FunctionData {
    if (this.textures.size)
      throw new EngineError('SCENE_NOT_SAVABLE', 'A saved scene cannot store a texture', {
        parameter: 'function',
      })
    return {
      name: this.name,
      nodes: this.nodes.map((node) => structuredClone(node)),
      outputs: this.results.map(({ name, pin }) => [name, { ...pin }] as const),
      ...(this.functions.size && { functions: functionsToJSON(this.functions) }),
    }
  }

  /** A function made again from `data`, every node and wire checked as when it was made. */
  static fromJSON(data: FunctionData) {
    if (!data || typeof data !== 'object' || !Array.isArray(data.nodes))
      throw graphError('not a saved material function')
    const fn = new MaterialFunction(data.name)
    for (const held of functionsFromJSON(data.functions)) fn.holdFunction(held)
    for (const node of data.nodes) {
      if (node.id !== fn.nodes.length)
        throw graphError('a saved function lists its nodes out of order', { node: fn.nodes.length })
      fn.addNode(node.kind, node.props, node.inputs)
    }
    for (const [name, pin] of data.outputs ?? []) fn.output(name, pin)
    return fn
  }

  /** A copy: the same nodes, textures and outputs, and copies of the functions it calls. */
  clone(): MaterialFunction {
    const fn = new MaterialFunction(this.name)
    for (const held of this.functions.values()) fn.holdFunction(held.clone())
    for (const node of this.nodes)
      fn.addNode(node.kind, node.props, node.inputs, this.textures.get(node.id))
    for (const { name, pin } of this.results) fn.output(name, pin)
    return fn
  }
}

/** The functions `held` holds as a saved world holds them, by name. */
export const functionsToJSON = (held: ReadonlyMap<string, MaterialFunction>) =>
  Object.fromEntries([...held].map(([name, fn]) => [name, fn.toJSON()]))

/** The functions of saved data made again, each checked: none where none is saved. */
export function functionsFromJSON(data: Readonly<Record<string, FunctionData>> | undefined) {
  if (data === undefined) return []
  if (!data || typeof data !== 'object') throw graphError('saved functions are listed by name')
  return Object.entries(data).map(([name, saved]) => {
    const fn = MaterialFunction.fromJSON(saved)
    if (fn.name !== name) throw graphError(`a saved function is listed under another name`)
    return fn
  })
}
