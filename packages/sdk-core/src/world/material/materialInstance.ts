import { createListeners } from '../../runtime/listeners.ts'
import { copyMaterial, ownCopy, wearGraph, type Material } from './material.ts'
import { MaterialGraph } from './graph/api.ts'
import type { ParameterValue } from './graph/graph.ts'
import { GraphInstance, heldCopy } from './graph/instance.ts'
import { assertParameterValue } from './graph/parameterValue.ts'
import { graphError } from './graph/valueType.ts'

/** A material instance (`materialInstance`): a material, its parent named. */
export type MaterialInstance = Material & {
  /** The material it is an instance of: a material, or another instance. */
  readonly parent: Material
  /** Always `true`: tells an instance apart from a material of its own. */
  readonly isMaterialInstance: true
  /** Its graph: an instance of its parent's (`GraphInstance`), none while the parent wears none. */
  readonly graph: GraphInstance | undefined
  /** Its own name: its parent's name followed by `_Inst` where it is made — the parent's kind for a
   *  parent with none —, never following the parent's since.
   *  The one field it writes: nothing drawn changes, no wearer hears it. */
  name: string
}

type Heard = Material['_listeners']

/** Listeners that hear `source` only while one of them listens: an instance nobody hears is held
 *  by nothing of its parent. */
function relayListeners(source: () => Heard): Heard {
  const own = createListeners<[values?: boolean]>()
  const relay = (values?: boolean) => own.emit(values)
  const heard: Heard = {
    get size() {
      return own.size
    },
    subscribe(listener) {
      const first = own.size === 0
      own.subscribe(listener)
      if (first) source().subscribe(relay)
      return () => heard.unsubscribe(listener)
    },
    unsubscribe(listener) {
      own.unsubscribe(listener)
      if (own.size === 0) source().unsubscribe(relay)
    },
    emit: (values?: boolean) => own.emit(values),
    tell: (report: (error: unknown) => void, values?: boolean) => own.tell(report, values),
    clear() {
      own.clear()
      source().unsubscribe(relay)
    },
  }
  return heard
}

/** The refusal of a field written to an instance: every field but its parameters is its
 *  parent's. */
const fieldRefused = (field: string) =>
  graphError(
    `an instance changes only its parameters (instance.graph.set): '${field}' is its parent’s`,
    { field },
  )

/**
 * AN INSTANCE OF A MATERIAL: every field of `parent`, read where the
 * parent holds it — a write to the parent is the instance's too —, and a graph that is an instance
 * of the parent's (`GraphInstance`), its parameter values `values` written over the parent's. Its
 * program is the parent's: it costs no compile and no pipeline; a value written to its graph
 * (`instance.graph.set`) is written in place, as any parameter is. A field written to it is refused
 * (`INVALID_MATERIAL`): what changes the program — a blend, a side, a graph — is the parent's to
 * change. Its name alone is its own (`MaterialInstance.name`).
 *
 * Nothing of the parent holds it while no mesh of a world wears it: its version is its own writes
 * and the parent's, read when asked, and it hears the parent only while it is heard itself. Its
 * copy (`clone`) is a material of its own holding its values.
 */
export function materialInstance(
  parent: Material,
  values: Readonly<Record<string, ParameterValue>> = {},
): MaterialInstance {
  if (!parent?.isMaterial) throw graphError('an instance needs a parent material')
  if (!parent.graph && Object.keys(values).length)
    throw graphError('an instance writes the parameters of its parent’s graph: it wears none')
  for (const [name, value] of Object.entries(values))
    assertParameterValue(parent.graph!, name, value)
  let graph: GraphInstance | undefined
  let writes = 0
  let name = `${(parent.name as string) || parent.kind}_Inst`
  const listeners = relayListeners(() => parent._listeners)
  const heard = (values: boolean) => {
    writes++
    listeners.emit(values)
  }
  /** The instance of the parent's graph as it stands, made again over a graph the parent took
   *  since, the values written kept. */
  const graphOf = () => {
    const from = parent.graph as MaterialGraph | undefined
    if (graph?.parent === from) return graph
    const kept = graph ? Object.fromEntries(graph.overrides) : values
    graph?._listeners.unsubscribe(heard)
    // The instance replaced hears nothing more: no texture it wrote holds it.
    graph?.dispose()
    graph = from ? new GraphInstance(from, kept) : undefined
    graph?._listeners.subscribe(heard)
    return graph
  }
  graphOf()
  const own: Record<string, () => unknown> = {
    graph: graphOf,
    version: () => writes + parent.version,
    _listeners: () => listeners,
    parent: () => parent,
    name: () => name,
    isMaterialInstance: () => true,
    dispose: () => () => {
      graph?._listeners.unsubscribe(heard)
      listeners.clear()
    },
  }
  const named = (value: unknown) => {
    if (typeof value !== 'string')
      throw graphError('an instance’s name is a string', { name: value })
    name = value
  }
  const instance = new Proxy(parent, instanceTraps(own, named)) as unknown as MaterialInstance
  releases.set(instance, () => {
    graph?._listeners.unsubscribe(heard)
    graph?.dispose()
    graph = undefined
  })
  return instance
}

/** What lets each instance's graph go (`releaseInstance`). */
const releases = new WeakMap<object, () => void>()

/** @internal `instance`'s graph let go — the instance of its parent's graph it holds now, never
 *  one made by reading it —: an instance the engine made and lets go for good (a terrain's
 *  component dressed again) holds no listener on the textures it wrote. Nothing for a material that
 *  is no instance. */
export const releaseInstance = (instance: Material) => releases.get(instance)?.()

/** The traps of an instance: a field `own` names read from it — its graph, its version, its
 *  listeners, its name —, any other from the parent; a write refused, but of its name (`named`). */
function instanceTraps(
  own: Record<string, () => unknown>,
  named: (value: unknown) => void,
): ProxyHandler<Material> {
  const owned = (key: string | symbol): key is string =>
    typeof key === 'string' && Object.hasOwn(own, key)
  return {
    get: (target, key, receiver) => (owned(key) ? own[key]() : Reflect.get(target, key, receiver)),
    set: (_, key, value) => {
      if (key === 'name') named(value)
      else if (key !== 'needsUpdate') throw fieldRefused(String(key))
      return true
    },
    defineProperty: (_, key) => {
      throw fieldRefused(String(key))
    },
    deleteProperty: (_, key) => {
      throw fieldRefused(String(key))
    },
    ownKeys: (target) => {
      const keys = Reflect.ownKeys(target)
      if (own.graph() && !keys.includes('graph')) keys.push('graph')
      if (!keys.includes('name')) keys.push('name')
      return keys
    },
    getOwnPropertyDescriptor: (target, key) => {
      if (key !== 'graph' && key !== 'version' && key !== 'name')
        return Reflect.getOwnPropertyDescriptor(target, key)
      const value = own[key]()
      if (value === undefined) return undefined
      return { value, writable: true, enumerable: true, configurable: true }
    },
  }
}

/** The copy a world's material table keeps of `material` (`createWorldMaterials`): its
 *  copy (`clone`), its graph as the table holds it (`heldCopy`) — an instance's over one copy of
 *  its parent, shared by every instance of it —, standing for `material` where its program is
 *  refused (`wearGraph`): every copy of it is said refused as that material, once, whatever other
 *  material wears the same graph. */
export function heldMaterialCopy(material: Material) {
  const copy = copyMaterial(material, (value) =>
    value instanceof MaterialGraph ? heldCopy(value) : ownCopy(value),
  )
  if (copy.graph) wearGraph(copy.graph, material)
  return copy
}
