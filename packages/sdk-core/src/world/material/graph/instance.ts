import type { Texture } from '../../texture/texture.ts'
import { MaterialGraph } from './api.ts'
import { HOLD_VALUE, ownParameter, type ParameterValue } from './graph.ts'
import { graphError } from './valueType.ts'

/** The refusal of a write an instance does not make: its program is its parent's; a node refused
 *  names the rank it would have taken. */
const shapeRefused = (node?: number) =>
  graphError(
    'an instance changes only its parameters: its nodes are its parent graph’s',
    node === undefined ? {} : { node },
  )

const isTexture = (value: unknown): value is Texture => !!(value as Texture | null)?.isTexture

/**
 * AN INSTANCE OF A GRAPH: the nodes, wires, outputs,
 * closures, textures and functions of its parent — the very ones, read where the parent holds them,
 * so that a node written to the parent is the instance's too —, and parameter values of its own
 * written over the parent's (`set`, dropped by `unset`): its values are the parent's at each read,
 * those it overrides aside. Its program is the parent's text (`signature`), compiled once for both
 * (`compileGraph`): an instance costs no compile and no pipeline. A node, an output or a closure
 * written to it is refused.
 *
 * Nothing of the parent holds it: its shape, its version and its values are read from the parent
 * when asked, and an instance nobody holds is collected. A copy (`clone`) is a graph of its own
 * holding the instance's values, as a saved world stores it (`toJSON`).
 */
export class GraphInstance extends MaterialGraph {
  /** The graph it is an instance of: a graph, or another instance. */
  readonly parent: MaterialGraph
  /** The values it writes over its parent's, by parameter name. */
  readonly overrides = new Map<string, ParameterValue>()
  /** Its own writes, the parent's version added to make its version. */
  private writes = 0
  private merged: { version: number; values: Map<string, ParameterValue> } | undefined
  /** What a texture it overrides with tells: it changed. */
  private readonly retold = () => this.changed()

  constructor(parent: MaterialGraph, values: Readonly<Record<string, ParameterValue>> = {}) {
    if (!parent?.isMaterialGraph) throw graphError('an instance needs a parent graph')
    super(parent.domain)
    this.parent = parent
    for (const key of ['nodes', 'outputs', 'closureNodes', 'textures', 'functions'] as const)
      Object.defineProperty(this, key, { value: parent[key] })
    Object.defineProperty(this, 'shape', { get: () => parent.shape })
    Object.defineProperty(this, 'closureRoot', { get: () => parent.closureRoot })
    Object.defineProperty(this, 'version', { get: () => this.writes + parent.version })
    Object.defineProperty(this, 'values', { get: () => this.mergedValues() })
    for (const [name, value] of Object.entries(values)) this[HOLD_VALUE](name, value)
  }

  /** A write of its own: its version is its writes and its parent's. */
  protected override changed(values = false) {
    this.writes++
    this._listeners.emit(values)
  }

  /** The parent's values, then its own over them; made again only once one of them moved. */
  private mergedValues() {
    const version = this.version
    if (this.merged?.version !== version) {
      const values = new Map(this.parent.values)
      for (const [name, value] of this.overrides) values.set(name, value)
      this.merged = { version, values }
    }
    return this.merged.values
  }

  /** @internal Holds `value` over the parent's value of the parameter `name`: what a write (`set`,
   *  checked against the parent's nodes) keeps, and what a copy's values carry (`HOLD_VALUE`). */
  override [HOLD_VALUE](name: string, value: ParameterValue) {
    const was = this.overrides.get(name)
    if (isTexture(value)) value._listeners?.subscribe(this.retold)
    this.overrides.set(name, value)
    this.release(was, value)
    this.changed(true)
  }

  /** Stops hearing the textures it writes over its parent's: an instance let go for good — a
   *  component's, dressed again (`dressHeld`) — holds no listener on a texture that outlives it.
   *  Its parent, its nodes and its functions, the parent's, are left as they are. */
  override dispose() {
    for (const value of this.overrides.values())
      if (isTexture(value)) value._listeners?.unsubscribe(this.retold)
    this._listeners.clear()
  }

  /** Drops the value written over the parameter `name`: it reads the parent's again. */
  unset(name: string) {
    const was = this.overrides.get(name)
    if (!this.overrides.delete(name)) return
    this.release(was)
    this.changed(true)
  }

  /** Stops hearing the texture `was`, unless it is `now` or another override holds it. */
  private release(was: ParameterValue | undefined, now?: ParameterValue) {
    if (!isTexture(was) || was === now) return
    if (![...this.overrides.values()].includes(was)) was._listeners?.unsubscribe(this.retold)
  }

  /** The parent's program: one text for both, compiled once. */
  override signature() {
    return this.parent.signature()
  }

  override addNode(): never {
    throw shapeRefused(this.nodes.length)
  }
  override addClosureNode(): never {
    throw shapeRefused()
  }
  override setClosureRoot(): never {
    throw shapeRefused()
  }
  override output(): never {
    throw shapeRefused()
  }
  /** An instance follows no collection itself: its parent does, and it reads the parent's
   *  values. */
  protected override followCollections() {}
}

/** The copy of each parent the held copies of its instances stand over, at the version it was
 *  taken (`heldCopy`). */
const frozen = new WeakMap<MaterialGraph, { version: number; copy: MaterialGraph }>()

/**
 * A copy of `graph` as a world's material table keeps it (`heldMaterialCopy`): its copy (`clone`),
 * but an instance's an instance over one copy of its parent — taken once while the parent's version
 * stands, its signature carried (`clone`), and shared by every instance of the parent — holding the
 * instance's own values: a thousand instances add no node and sign nothing again. Nothing writes
 * that copy of the parent: it stands for the parent as it was.
 */
export function heldCopy(graph: MaterialGraph): MaterialGraph {
  if (!(graph instanceof GraphInstance)) return graph.clone()
  const { parent } = graph
  let held = frozen.get(parent)
  if (held?.version !== parent.version)
    frozen.set(parent, (held = { version: parent.version, copy: parent.clone() }))
  const own = [...graph.overrides].map(([name, value]) => [name, ownParameter(value)] as const)
  return new GraphInstance(held.copy, Object.fromEntries(own))
}
