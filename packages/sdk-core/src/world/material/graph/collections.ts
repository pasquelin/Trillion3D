import type { GraphStore } from './graph.ts'
import { graphError } from './valueType.ts'

/** A value of a parameter collection: a number, or a vector of two to four numbers. */
export type CollectionValue = number | readonly number[]

/** A graph that reads a collection: the graph, held weakly, and the parameters of it it reads. */
interface Reader {
  readonly graph: WeakRef<GraphStore>
  readonly names: Set<string>
}

/** The collection of a name, if one is made, and the graphs that read that name. */
interface Channel {
  collection?: ParameterCollection
  readonly readers: Set<Reader>
}

/** The channels by collection name: a graph may read a collection made after it. */
const channels = new Map<string, Channel>()
/** Each graph's reader of each collection it reads, by collection name. */
const readers = new WeakMap<GraphStore, Map<string, Reader>>()
/** A graph collected takes its reader out of its channel: a collection never written again holds
 *  none of the graphs a page made and let go. */
const gone = new FinalizationRegistry<{ channel: Channel; reader: Reader }>(({ channel, reader }) =>
  channel.readers.delete(reader),
)

/** The name of the parameter a graph takes the value of `name` of the collection `collection`
 *  under: its compiled slot and its key in the graph's values (`GraphStore.values`). */
export const collectionSlot = (collection: string, name: string) => `@${collection}/${name}`

/** How many graphs' readers the collection named `name` holds.
 *  @internal */
export const collectionReaders = (name: string) => channels.get(name)?.readers.size ?? 0

const channelOf = (name: string) => {
  let channel = channels.get(name)
  if (!channel) channels.set(name, (channel = { readers: new Set() }))
  return channel
}

/** `value` checked and frozen: a finite number, or two to four finite numbers. */
function collectionValue(collection: string, name: string, value: unknown): CollectionValue {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  const vector = value as readonly number[]
  if (
    Array.isArray(vector) &&
    vector.length >= 2 &&
    vector.length <= 4 &&
    vector.every((n) => typeof n === 'number' && Number.isFinite(n))
  )
    return Object.freeze([...vector])
  throw graphError(
    `parameter '${name}' of collection '${collection}' is a number or two to four numbers`,
    { collection, name },
  )
}

/** Writes the value `name` of `collection` to the graph of `reader`, where it changed. */
function give(reader: Reader, collection: ParameterCollection, name: string) {
  const graph = reader.graph.deref()
  const value = collection.get(name)
  if (!graph || value === undefined) return
  const slot = collectionSlot(collection.name, name)
  if (graph.values.get(slot) !== value) graph.set(slot, value)
}

/**
 * A PARAMETER COLLECTION (Unreal's Material Parameter Collection): named values that every graph
 * which reads them (`graph.collectionParameter(collection, name)`) takes, a write of one reaching
 * each of them at the next image. A graph reads a collection by its name: one made after the graph
 * is read from then on, and two collections never hold one name at once (`dispose` frees it).
 *
 * A write is a write of each reading graph's value (`GraphStore.set`), under the name
 * `collectionSlot` gives: no program is compiled again, and the values reach the GPU as any other
 * parameter's, once an image however many writes it saw. A graph is held weakly: one nobody holds
 * any more reads nothing.
 */
export class ParameterCollection {
  /** Always `true`: tells a collection apart from anything else. */
  readonly isParameterCollection = true as const
  /** The name graphs read it by. */
  readonly name: string
  private readonly held = new Map<string, CollectionValue>()
  /** Bumped by every write. */
  version = 0

  constructor(name: string, values: Readonly<Record<string, CollectionValue>> = {}) {
    if (typeof name !== 'string' || !name) throw graphError('a parameter collection needs a name')
    const channel = channelOf(name)
    if (channel.collection)
      throw graphError(`a parameter collection named '${name}' exists: dispose it first`, {
        collection: name,
      })
    this.name = name
    for (const [key, value] of Object.entries(values))
      this.held.set(key, collectionValue(name, key, value))
    channel.collection = this
    this.tell()
  }

  /** The value of the parameter `name`; none for a parameter the collection does not have. */
  get(name: string): CollectionValue | undefined {
    return this.held.get(name)
  }

  /** The names of its parameters, in the order they were given. */
  names() {
    return [...this.held.keys()]
  }

  /** Gives the parameter `name` a value of its kind — a number stays a number, a vector a vector —:
   *  every graph that reads it takes it at the next image. */
  set(name: string, value: CollectionValue) {
    const was = this.held.get(name)
    if (was === undefined)
      throw graphError(`parameter collection '${this.name}' has no parameter '${name}'`, {
        collection: this.name,
        name,
      })
    const next = collectionValue(this.name, name, value)
    if (typeof next !== typeof was)
      throw graphError(`parameter '${name}' of collection '${this.name}' keeps its kind`, {
        collection: this.name,
        name,
      })
    this.held.set(name, next)
    this.version++
    this.tell(name)
  }

  /** Frees its name: the graphs that read it keep the values they took. */
  dispose() {
    const channel = channels.get(this.name)
    if (channel?.collection === this) channel.collection = undefined
  }

  /** Writes `name` (every parameter where none is given) to every graph that reads it: nothing is
   *  made by a write. */
  private tell(name?: string) {
    for (const reader of channelOf(this.name).readers)
      if (name === undefined) for (const read of reader.names) give(reader, this, read)
      else if (reader.names.has(name)) give(reader, this, name)
  }
}

/** Makes `graph` read the parameter `name` of the collection named `collection`: it takes its value
 *  now, if the collection is made — a name it follows already too, so a value written over it since
 *  (a saved graph's, `MaterialGraph.fromJSON`) gives way to the live one —, and at each write of it
 *  from then on. */
export function followCollection(graph: GraphStore, collection: string, name: string) {
  let held = readers.get(graph)
  if (!held) readers.set(graph, (held = new Map()))
  let reader = held.get(collection)
  if (!reader) {
    const channel = channelOf(collection)
    held.set(collection, (reader = { graph: new WeakRef(graph), names: new Set() }))
    channel.readers.add(reader)
    gone.register(graph, { channel, reader })
  }
  reader.names.add(name)
  const made = channels.get(collection)?.collection
  if (made) give(reader, made, name)
}
