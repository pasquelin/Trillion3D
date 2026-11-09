import type { Pin } from './graph.ts'
import { InputGraph } from './inputs.ts'
import type { MaterialFunction } from './functions.ts'
import { followCollection, type ParameterCollection } from './collections.ts'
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
 * THE GRAPHS THAT CALL MATERIAL FUNCTIONS (Unreal's Material Function Call): a graph holds the
 * functions its call nodes run by name (`functions`), the named sub-graphs of `functions.ts`, and
 * hears each: a write to a function is a change of the program of every graph that calls it. A call
 * node's inputs are the function's inputs, wired by name; its outputs are the function's, in order.
 * A graph is compiled with its calls flattened (`flatten.ts`): one program, as the function's nodes
 * written in place of the call.
 */
export class CallGraph extends InputGraph {
  /** The material functions the graph's calls run, by name. */
  readonly functions = new Map<string, MaterialFunction>()
  private called: { shape: number; text: string } | undefined
  /** What a write of a function tells: the graph's program changed. */
  private readonly reshaped = () => {
    this.shape++
    this.changed()
    this.followCollections()
  }

  /** Calls `fn` with `inputs` wired to its inputs by name; returns the wire of each of its outputs,
   *  by name. An input not wired takes what the function says (`FunctionInputOptions`). */
  call(fn: MaterialFunction, inputs: Record<string, Pin> = {}): Record<string, Pin> {
    // A refusal names the rank the call would have taken, as every node refused as it is added.
    const node = this.nodes.length
    if (!fn?.isMaterialFunction) throw graphError('a call runs a material function', { node })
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

  /** Whether `target` is among the functions this graph's calls run, at any depth. */
  private reaches(target: CallGraph): boolean {
    for (const fn of this.functions.values()) if (fn === target || fn.reaches(target)) return true
    return false
  }

  /** Refuses `fn` where the graph holds another function of its name, or where it would call
   *  itself. */
  protected assertHoldable(fn: MaterialFunction) {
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
  protected holdFunction(fn: MaterialFunction, follow = true) {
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

  /** The program as text (`GraphStore.signature`), the functions' own after it: a function changed
   *  is another program. */
  override signature(): string {
    const own = super.signature()
    if (!this.functions.size) return own
    if (this.called?.shape !== this.shape) {
      const held: [string, string][] = [...this.functions].map(([name, fn]) => [
        name,
        fn.signature(),
      ])
      this.called = { shape: this.shape, text: `${own}|${JSON.stringify(held)}` }
    }
    return this.called.text
  }
}
