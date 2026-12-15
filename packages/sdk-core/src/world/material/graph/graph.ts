import type { MaterialDomain } from '../../../contracts/volumeMaterial.ts'
import { createListeners } from '../../../runtime/listeners.ts'
import type { Texture } from '../../texture/texture.ts'
import {
  NODE_SPECS,
  outputMasks,
  type NodeKind,
  type NodeProp,
  type NodeSpec,
} from './nodeSpecs.ts'
import { assertDomainOutput, isGraphDomain, type GraphOutput } from './outputs.ts'
import {
  assertClosureNode,
  operandPins,
  type ClosureNode,
  type ClosureNodeInput,
} from './closures.ts'
import { graphError } from './valueType.ts'
import type { FunctionData } from './functions.ts'
import { renamed } from '../../../contracts/renamedNames.ts'

/** A wire's source: the output `output` of the node `node`. */
export interface Pin {
  /** The rank of the source node: its `GraphNode.id`. */
  readonly node: number
  /** Which output of that node, by its index. */
  readonly output: number
}

/** A node as a graph holds and saves it: its rank, its kind, its properties and its input wires. */
export interface GraphNode {
  /** The node's rank in the graph, which the wires of other nodes refer to. */
  readonly id: number
  /** The node's kind, which names what it computes. */
  readonly kind: NodeKind
  /** The node's own settings, by name. */
  readonly props: Record<string, NodeProp>
  /** The wire feeding each input, by input name. */
  readonly inputs: Record<string, Pin>
}

/** A graph as a saved world holds it. A texture is not stored: a graph that holds one refuses to
 *  be saved, as a material that holds one does. */
export interface GraphData {
  /** The domain the material is for, which sets what its outputs may be. */
  readonly domain: MaterialDomain
  /** Every node of the graph. */
  readonly nodes: readonly GraphNode[]
  /** The wire feeding each output of the graph, by output name. */
  readonly outputs: Partial<Record<GraphOutput, Pin>>
  /** The numbers written to parameters by name (`set`). */
  readonly values?: Record<string, number | readonly number[]>
  /** The closure tree (`closures.ts`), none for a surface of one closure wired on `outputs`. */
  readonly closures?: { readonly nodes: readonly ClosureNode[]; readonly root: number }
  /** The material parts its call nodes run, by name (`functions.ts`). */
  readonly functions?: Readonly<Record<string, FunctionData>>
}

/** The graphs made so far: each one's identity, which what keys a material by its graph reads. */
let made = 0

/** A value a parameter takes: a scalar, a colour or vector, or a texture. */
export type ParameterValue = number | readonly number[] | Texture

/** Whether a parameter value is a colour or vector: numbers in an array, not a number or a texture. */
export const isVectorValue = (value: unknown): value is readonly number[] =>
  typeof value === 'object' && value !== null && !(value as Partial<Texture>).isTexture

/** A parameter value as a copy holds it: a colour or vector in an array of its own — the page may
 *  write its array in place —, a number or a texture itself. */
export const ownParameter = (value: ParameterValue): ParameterValue =>
  isVectorValue(value) ? Array.from(value) : value

/** The key of a graph's held write, the engine's alone: what writes a parameter's value past the
 *  check a page's `set` makes — a copy (`MaterialGraph.clone`), a saved graph read back
 *  (`fromJSON`), an instance made again, a world's copy of a material (`writeGraphValues`) —, as a
 *  material's `HOLD` writes its fields. */
export const HOLD_VALUE: unique symbol = Symbol('hold value')

const sameKind = (given: NodeProp, start: NodeProp) =>
  Array.isArray(start)
    ? Array.isArray(given) && given.every((n) => Number.isFinite(n))
    : typeof given === typeof start && (typeof given !== 'number' || Number.isFinite(given))

/**
 * THE STORE OF A MATERIAL GRAPH: nodes wired into the outputs of one domain. A wire may only name a
 * node already in the graph, so a graph has no cycle. Parameters are named; their values (`set`)
 * are kept beside the nodes and override the node's own. A write tells the material that holds it.
 */
export class GraphStore {
  readonly isMaterialGraph = true as const
  /** Tells this graph from every other: a copy has its own. */
  readonly id = ++made
  readonly domain: MaterialDomain
  readonly nodes: GraphNode[] = []
  readonly outputs: Partial<Record<GraphOutput, Pin>> = {}
  /** The nodes of the closure tree and the rank of its root, none while the surface is of one closure (`closures.ts`). */
  readonly closureNodes: ClosureNode[] = []
  closureRoot: number | undefined
  /** The texture of a texture node, by node rank. */
  readonly textures = new Map<number, Texture>()
  /** The values written by name to a parameter, over those of its nodes. */
  readonly values = new Map<string, ParameterValue>()
  /** Bumped by every write. */
  version = 0
  /** Bumped by every write that changes the program the graph compiles to — a node, an output —,
   *  not by one that only gives a parameter a value: what the compiled programs are kept by. */
  shape = 0
  private signed: { shape: number; text: string } | undefined
  private valued: { version: number; text: string } | undefined
  /** Who hears its writes, told whether only the values written to its parameters moved. */
  readonly _listeners = createListeners<[values: boolean]>()
  /** What the textures the graph reads tell: one function, so a texture holds it once. */
  private readonly heard = () => this.changed()

  constructor(given: MaterialDomain) {
    // A domain named as it was before it was renamed (a saved graph's, a page's) is taken under its new name.
    const domain = renamed('materialDomain', given)
    if (!isGraphDomain(domain)) throw graphError(`unknown domain '${String(domain)}'`)
    this.domain = domain
  }

  /** Stops hearing the textures its nodes and its parameters hold: a graph let go for good — a
   *  copy the engine made for itself — holds no listener on a texture that outlives it. What hears
   *  it is told nothing more. */
  dispose() {
    for (const texture of this.textures.values()) texture._listeners?.unsubscribe(this.heard)
    for (const value of this.values.values())
      if ((value as Texture).isTexture) (value as Texture)._listeners?.unsubscribe(this.heard)
    this._listeners.clear()
  }

  /** Tells the material holding this graph that it changed: `values` when only the values written
   *  to its parameters did (`set`), its program and its textures as they were. */
  protected changed(values = false) {
    this.version++
    this._listeners.emit(values)
  }

  /** Adds a node with the properties and wires given over its kind's defaults; returns its
   *  first output. A property or an input the kind does not have is refused, naming the rank the
   *  node would have taken (`node`). */
  addNode(
    kind: NodeKind,
    props: Record<string, NodeProp> = {},
    inputs: Record<string, Pin> = {},
    texture?: Texture,
  ): Pin {
    const id = this.nodes.length
    const spec: NodeSpec | undefined = NODE_SPECS[kind]
    if (!spec) throw graphError(`unknown node '${String(kind)}'`, { node: id })
    for (const [name, value] of Object.entries(props))
      if (!(name in spec.props) || !sameKind(value, spec.props[name]))
        throw graphError(`${kind} has no property '${name}' of that kind`, { node: id, kind, name })
    for (const [name, pin] of Object.entries(inputs)) {
      // A call's inputs are its function's (`calls.ts`), checked where it is made and flattened.
      if (kind !== 'call' && !spec.inputs.includes(name))
        throw graphError(`${kind} has no input '${name}'`, { node: id, kind, name })
      this.assertPin(pin, id)
    }
    const held = { ...spec.props, ...props }
    // The image a scene texture node reads, named as it was before it was renamed, read under its new name.
    if (kind === 'sceneTexture' || kind === 'sceneTextureSize')
      held.id = renamed('sceneTexture', held.id)
    this.nodes.push({ id, kind, props: held, inputs: { ...inputs } })
    if (texture) this.holdTexture(id, texture)
    this.shape++
    this.changed()
    return { node: id, output: 0 }
  }

  /** Adds a closure node (`closures.ts`) after the ones it names; returns its rank. */
  addClosureNode(node: ClosureNodeInput): number {
    if (this.domain !== 'surface') throw graphError('only a surface has closures')
    assertClosureNode(node, this.closureNodes.length)
    const made = { ...node, id: this.closureNodes.length } as ClosureNode
    for (const pin of node.kind === 'slab' ? Object.values(node.attributes) : operandPins(made))
      this.assertPin(pin)
    this.closureNodes.push(made)
    this.shape++
    this.changed()
    return made.id
  }

  /** Makes the closure node `root` the tree's root: the surface then has the closures the tree flattens to. */
  setClosureRoot(root: number) {
    if (!this.closureNodes[root]) throw graphError('the closure root does not exist', { root })
    this.closureRoot = root
    this.shape++
    this.changed()
  }

  /** Refuses a wire to a node or an output that does not exist, naming the node `reader` that
   *  reads it where one does. */
  protected assertPin(pin: Pin, reader?: number) {
    const node = this.nodes[pin?.node]
    if (
      !node ||
      !Number.isInteger(pin.output) ||
      pin.output < 0 ||
      pin.output >= outputMasks(node.kind, node.props).length
    )
      throw graphError('a wire names a node or output that does not exist', {
        pin,
        ...(reader !== undefined && { node: reader }),
      })
  }

  private holdTexture(id: number, texture: Texture) {
    if (!texture.isTexture) throw graphError('a texture node needs a texture', { node: id })
    this.textures.set(id, texture)
    texture._listeners?.subscribe(this.heard)
  }

  /** The program of the graph as text (`signatureText`). Two graphs with the same text compile
   *  alike; kept while no node or output is written. */
  signature() {
    if (this.signed?.shape !== this.shape)
      this.signed = { shape: this.shape, text: this.signatureText() }
    return this.signed.text
  }

  /** The program as text, made again: its nodes, their wires, its outputs and the textures of its
   *  nodes by identity — and what a kind of graph adds to them (its functions, its name). */
  protected signatureText() {
    const nodes = this.nodes.map(({ kind, props, inputs }) => [kind, props, inputs])
    const held = [...this.textures].map(([node, texture]) => `${node}:${texture.id}`)
    const tree = this.closureRoot === undefined ? [] : [this.closureNodes, this.closureRoot]
    return JSON.stringify([this.domain, nodes, this.outputs, held, ...tree])
  }

  /** Takes the signature of `source`, of which this graph is a copy node for node: a copy signs
   *  nothing again. */
  protected signedAs(source: { signature(): string }) {
    this.signed = { shape: this.shape, text: source.signature() }
  }

  /** The values written to parameters as text, a texture by identity: what a repaint in place
   *  compares; kept while nothing is written. */
  valuesSignature() {
    if (this.valued?.version === this.version) return this.valued.text
    const written = [...this.values].map(([name, value]) => [
      name,
      (value as Texture).isTexture ? `texture:${(value as Texture).id}` : value,
    ])
    const text = JSON.stringify(written)
    this.valued = { version: this.version, text }
    return text
  }

  /** The textures the graph reads: those of its nodes, and those written to its texture parameters. */
  readTextures(): Texture[] {
    const written = [...this.values.values()].filter((value): value is Texture =>
      Boolean((value as Texture).isTexture),
    )
    return [...new Set([...this.textures.values(), ...written])]
  }

  /** Wires `pin` into the output `name` of the graph; the domain must read it. */
  output(name: string, pin: Pin) {
    assertDomainOutput(this.domain, name)
    this.assertPin(pin)
    this.outputs[name] = pin
    this.shape++
    this.changed()
  }

  /** Whether a node or a parameter of the graph still holds `texture`. */
  private reads(texture: Texture) {
    return [...this.textures.values(), ...this.values.values()].includes(texture)
  }

  /** Gives the parameter `name` a value: a number for a scalar, as many numbers as a vector or a
   *  colour holds, a texture for a texture parameter. */
  set(name: string, value: ParameterValue) {
    this[HOLD_VALUE](name, value)
  }

  /** @internal Holds `value` as the parameter `name`'s, unchecked (`HOLD_VALUE`): what a page's
   *  write keeps once checked, and what a copy, a saved graph read back and a world's copy of a
   *  material carry as they were held. */
  [HOLD_VALUE](name: string, value: ParameterValue) {
    const was = this.values.get(name)
    if ((value as Texture).isTexture) (value as Texture)._listeners?.subscribe(this.heard)
    this.values.set(name, value)
    if ((was as Texture | undefined)?.isTexture && was !== value && !this.reads(was as Texture))
      (was as Texture)._listeners?.unsubscribe(this.heard)
    this.changed(true)
  }
}
