import { EngineError } from '../../../contracts/cache.ts'
import type { Texture } from '../../texture/texture.ts'
import { HOLD_VALUE, type GraphNode, type ParameterValue, type Pin } from './graph.ts'
import type { NodeKind } from './nodeSpecs.ts'
import { InputGraph } from './inputs.ts'
import type { MaterialPart } from './functions.ts'
import { followCollection, type ParameterCollection } from './collections.ts'
import { assertParameterValue } from './parameterValue.ts'
import { graphError } from './valueType.ts'

/** The collection parameters `graph` reads, its functions' among them, as collection and name. */
function collectionReads(graph: CallGraph, into: [string, string][] = []) {
  for (const node of graph.nodes)
    if (node.kind === 'collectionParameter')
      into.push([node.props.collection as string, node.props.name as string])
  for (const fn of graph.functions.values()) collectionReads(fn, into)
  return into
}

/**
 * THE GRAPHS THAT CALL MATERIAL PARTS: a graph holds the
 * functions its call nodes run by name (`functions`), the named sub-graphs of `functions.ts`, and
 * hears each: a write to a function is a change of the program of every graph that calls it. A call
 * node's inputs are the function's inputs, wired by name; its outputs are the function's, in order.
 * A graph is compiled with its calls flattened (`flatten.ts`): one program, as the function's nodes
 * written in place of the call.
 */
export class CallGraph extends InputGraph {
  /** The material parts the graph's calls run, by name. */
  readonly functions = new Map<string, MaterialPart>()
  /** The functions it made for itself — a copy's (`clone`), a saved graph's read back
   *  (`fromJSON`) —, which no other graph holds: those its `dispose` lets go. */
  private readonly owned = new Set<MaterialPart>()
  /** What a write of a function tells: the graph's program changed. */
  private readonly reshaped = () => {
    this.shape++
    this.changed()
    this.followCollections()
  }

  /** Stops hearing its functions (`GraphStore.dispose`), and lets go of those it made for itself
   *  (`owned`): one a page gave it, which other graphs may call, is left as it is. */
  override dispose() {
    for (const fn of this.functions.values()) {
      fn._listeners.unsubscribe(this.reshaped)
      if (this.owned.has(fn)) fn.dispose()
    }
    this.owned.clear()
    super.dispose()
  }

  /** Calls `fn` with `inputs` wired to its inputs by name; returns the wire of each of its outputs,
   *  by name. An input not wired takes what the function says (`FunctionInputOptions`). */
  call(fn: MaterialPart, inputs: Record<string, Pin> = {}): Record<string, Pin> {
    // A refusal names the rank the call would have taken, as every node refused as it is added.
    const node = this.nodes.length
    if (!fn?.isMaterialPart) throw graphError('a call runs a material part', { node })
    const names = fn.inputNames()
    for (const name of Object.keys(inputs))
      if (!names.includes(name))
        throw graphError(`function '${fn.name}' has no input '${name}'`, { node, input: name })
    const outputs = fn.outputNames()
    if (!outputs.length) throw graphError(`function '${fn.name}' has no output`, { node })
    this.assertHoldable(fn)
    const at = this.addNode('call', { function: fn.name, outputs: outputs.length }, inputs)
    this.holdFunction(fn)
    return Object.fromEntries(outputs.map((name, output) => [name, { node: at.node, output }]))
  }

  /** The parameter `name` of the parameter collection `collection` (`collections.ts`): a scalar
   *  or a vector as the collection holds it, the value it holds now its default. */
  collectionParameter(collection: ParameterCollection, name: string) {
    const value = collection?.get(name)
    if (value === undefined)
      throw graphError(`parameter collection '${collection?.name}' has no parameter '${name}'`, {
        node: this.nodes.length,
      })
    const held = typeof value === 'number' ? [value] : [...value]
    const pin = this.addNode('collectionParameter', {
      collection: collection.name,
      name,
      value: held,
    })
    this.followCollections()
    return pin
  }

  /** Gives the parameter `name` a value (`GraphStore.set`): one that is not as many numbers as its
   *  vector parameter holds is refused, naming it (`assertParameterValue`). */
  override set(name: string, value: ParameterValue) {
    assertParameterValue(this, name, value)
    this[HOLD_VALUE](name, value)
  }

  /** Whether `target` is among the functions this graph's calls run, at any depth. */
  private reaches(target: CallGraph): boolean {
    for (const fn of this.functions.values()) if (fn === target || fn.reaches(target)) return true
    return false
  }

  /** Refuses `fn` where the graph holds another function of its name, or where it would call
   *  itself. */
  protected assertHoldable(fn: MaterialPart) {
    const held = this.functions.get(fn.name)
    if (held && held !== fn)
      throw graphError(`the graph holds another function named '${fn.name}'`, {
        node: this.nodes.length,
        function: fn.name,
      })
    if ((fn as CallGraph) === this || fn.reaches(this))
      throw graphError(`function '${fn.name}' would call itself`, {
        node: this.nodes.length,
        function: fn.name,
      })
  }

  /** Holds `fn` under its name, heard; with `follow`, the graph reads the collections it reads. */
  protected holdFunction(fn: MaterialPart, follow = true) {
    this.assertHoldable(fn)
    if (this.functions.get(fn.name) === fn) return
    this.functions.set(fn.name, fn)
    fn._listeners.subscribe(this.reshaped)
    if (follow) this.followCollections()
  }

  /** Makes the graph read the collection parameters it and its functions read
   *  (`followCollection`): what a graph worn by a material does. */
  protected followCollections() {
    for (const [collection, name] of collectionReads(this)) followCollection(this, collection, name)
  }

  /** The program as text (`GraphStore.signatureText`), the functions' own after it: a function
   *  changed is another program. */
  protected override signatureText(): string {
    const own = super.signatureText()
    if (!this.functions.size) return own
    const held = [...this.functions].map(([name, fn]) => [name, fn.signature()])
    return `${own}|${JSON.stringify(held)}`
  }

  /**
   * Makes the graph again from `functions` and `nodes`, each checked as when it was made: what a
   * copy (`clone`, with the `textures` of its nodes by rank) and a saved graph read back
   * (`fromJSON`, which holds none) share. A graph read back reads the collections its functions
   * read as it takes them; a copy follows none. A node out of its rank is refused, naming the first.
   */
  protected replay(
    functions: Iterable<MaterialPart>,
    nodes: readonly GraphNode[],
    textures?: ReadonlyMap<number, Texture>,
  ) {
    for (const fn of functions) {
      this.holdFunction(fn, !textures)
      this.owned.add(fn)
    }
    const what = (this as Partial<MaterialPart>).isMaterialPart ? 'function' : 'graph'
    for (const node of nodes) {
      if (node.id !== this.nodes.length)
        throw graphError(`a saved ${what} lists its nodes out of order`, {
          node: this.nodes.length,
        })
      this.addNode(node.kind, node.props, node.inputs, textures?.get(node.id))
    }
  }
}

/** Refuses to save `graph` where it holds a texture — a node's, or one of `written` —: a saved
 *  scene stores none. `parameter` names what is saved. */
export function assertSavable(
  graph: CallGraph,
  parameter: 'graph' | 'function',
  written: readonly ParameterValue[] = [],
) {
  if (graph.textures.size || written.some((value) => (value as Texture).isTexture))
    throw new EngineError('SCENE_NOT_SAVABLE', 'A saved scene cannot store a texture', {
      parameter,
    })
}

/** Whether `graph` holds a node of `kind`, in the functions it calls among them. */
export const holdsNode = (graph: CallGraph, kind: NodeKind): boolean =>
  graph.nodes.some((node) => node.kind === kind) ||
  [...graph.functions.values()].some((fn) => holdsNode(fn, kind))
