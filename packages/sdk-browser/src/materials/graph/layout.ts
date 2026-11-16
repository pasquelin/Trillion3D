import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import type { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import type { MaterialGraph } from '../../../../sdk-core/src/world/material/graph/api.ts'
import { graphError } from '../../../../sdk-core/src/world/material/graph/valueType.ts'
import { wordViews } from '../../gpu/core/wordViews.ts'

/** A parameter held in a vector slot of the values: a scalar reads its first component. */
export interface VectorSlot {
  readonly name: string
  readonly scalar: boolean
  readonly initial: readonly number[]
}

/** A texture held in a word of the values, by the texture itself or, for a parameter, by its name;
 *  or a sparse volume texture, by the scene node (`source`) that cites its volume: the word holds
 *  that node, which the host's volume table names (`Slots.sparseVolume`). */
export interface TextureSlot {
  readonly key: string
  readonly name?: string
  /** The texture, held weakly: a program is kept past the graphs that compiled it
   *  (`compileOnce.ts`, `surfaceClasses.ts`), and would keep a closed world's texture, its graph
   *  and its material with it; every graph of the program's text holds that very texture, which
   *  its signature names by identity, so the graph a slot is read for keeps it alive. */
  readonly texture?: WeakRef<Texture>
  readonly source?: number
}

/** The bytes of a four-component slot. */
const SLOT_BYTES = 16

/** `list`, written in place up to `count`, cut there where it was longer: a refill that keeps its
 *  length keeps its store, where emptying it by `length = 0` gave the store back and the next write
 *  made one (docs/engine/rules-across-files.md, "No garbage in a frame"). */
function endAt<T>(list: T[], count: number) {
  if (list.length !== count) list.length = count
  return list
}

/**
 * THE VALUES A COMPILED GRAPH READS, laid out: the vector slots first (a scalar or vector parameter
 * each, one slot a name), then the texture words (the slot of each texture in the colour atlas, the scene node of each sparse volume).
 * A parameter name used by two nodes is one slot; used as a scalar and as a vector it is refused.
 */
export class Slots {
  readonly vectors: VectorSlot[] = []
  readonly textures: TextureSlot[] = []

  /** The index of the vector slot of the parameter `name`, added the first time it is asked. */
  vector(name: string, scalar: boolean, initial: readonly number[]) {
    const at = this.vectors.findIndex((slot) => slot.name === name)
    if (at < 0) return this.vectors.push({ name, scalar, initial }) - 1
    if (this.vectors[at].scalar !== scalar)
      throw graphError(`parameter '${name}' is used as a scalar and as a vector`)
    return at
  }

  /** The index of the texture word of `key`, added the first time it is asked. */
  texture(key: string, texture: Texture, name?: string) {
    const at = this.textures.findIndex((slot) => slot.key === key)
    return at < 0 ? this.textures.push({ key, name, texture: new WeakRef(texture) }) - 1 : at
  }

  /** The index of the word of the sparse volume of `key`, added the first time it is asked. */
  sparseVolume(key: string, source: number, name?: string) {
    const at = this.textures.findIndex((slot) => slot.key === key)
    return at < 0 ? this.textures.push({ key, name, source }) - 1 : at
  }

  /** The node a sparse volume slot names now: the one written by its parameter's name, else its own. */
  private sourceOf(slot: TextureSlot, graph: MaterialGraph) {
    const override = slot.name === undefined ? undefined : graph.values.get(slot.name)
    return typeof override === 'number' ? override : slot.source!
  }

  /** The scene node each sparse volume slot of `graph` reads now, in the order of the slots,
   *  written into `into` — a list the caller holds, which a frame refills making nothing. */
  sparseNodes(graph: MaterialGraph, into: number[] = []) {
    const { textures } = this
    let count = 0
    for (let i = 0; i < textures.length; i++)
      if (textures[i].source !== undefined) into[count++] = this.sourceOf(textures[i], graph)
    return endAt(into, count)
  }

  /** The texture `slot`, a texture's, of `graph`, a graph of the program's text, reads now: the one
   *  written by its parameter's name, else its own, which `graph` holds (`TextureSlot.texture`). */
  private textureOf(slot: TextureSlot, graph: MaterialGraph) {
    const override = slot.name === undefined ? undefined : graph.values.get(slot.name)
    return (override as Texture | undefined)?.isTexture
      ? (override as Texture)
      : slot.texture!.deref()!
  }

  /** The texture each texture slot of `graph` reads now (`textureOf`), in the order of the slots,
   *  written into `into` — a list the caller holds, which a frame refills making nothing. */
  current(graph: MaterialGraph, into: Texture[] = []) {
    const { textures } = this
    let count = 0
    for (let i = 0; i < textures.length; i++)
      if (textures[i].source === undefined) into[count++] = this.textureOf(textures[i], graph)
    return endAt(into, count)
  }

  /** The words of texture slots, rounded up to whole four-word slots. */
  get textureRows() {
    return Math.max(ceilDiv(this.textures.length, 4), 1)
  }

  /** The bytes of the values: at least one slot of each kind. */
  get bytes() {
    return (Math.max(this.vectors.length, 1) + this.textureRows) * SLOT_BYTES
  }

  /** The word of the first texture in the values, past the vector slots. */
  private get firstTexture() {
    return Math.max(this.vectors.length, 1) * 4
  }

  /** Whether the values `fill` wrote from word `offset` of `words` name slot `slot` of the colour
   *  atlas: the word of one of its textures — a sparse volume's names a scene node, no slot. */
  namesSlot(words: Uint32Array, offset: number, slot: number) {
    const first = offset + this.firstTexture
    for (let i = 0; i < this.textures.length; i++)
      if (this.textures[i].source === undefined && words[first + i] === slot) return true
    return false
  }

  /**
   * Writes the values of `graph` into `out` at `offset`, a byte offset of a word: each parameter its
   * value (written by name with `graph.set`, else its node's), each texture the slot `slotOf` gives
   * it in the colour atlas. False when a texture has no slot yet: nothing is drawable until it has.
   * Through the word views `out` keeps (`wordViews`), with no list made: a frame that fills the
   * values of a graph at each image allocates nothing.
   */
  fill(
    graph: MaterialGraph,
    out: ArrayBuffer,
    offset: number,
    slotOf: (texture: Texture) => number | undefined,
  ) {
    const { f: floats, u: words } = wordViews(out)
    const base = offset / 4
    floats.fill(0, base, base + this.bytes / 4)
    const { vectors, textures } = this
    for (let i = 0; i < vectors.length; i++) {
      const slot = vectors[i],
        at = base + i * 4,
        given = graph.values.get(slot.name)
      if (typeof given === 'number') {
        floats[at] = given
        continue
      }
      const value = Array.isArray(given) ? (given as readonly number[]) : slot.initial
      for (let k = 0; k < value.length && k < 4; k++) floats[at + k] = value[k]
      if (value.length === 3 && !slot.scalar) floats[at + 3] = 1
    }
    const first = base + this.firstTexture
    for (let i = 0; i < textures.length; i++) {
      const slot = textures[i]
      if (slot.source !== undefined) {
        words[first + i] = this.sourceOf(slot, graph)
        continue
      }
      const place = slotOf(this.textureOf(slot, graph))
      if (place === undefined) return false
      words[first + i] = place
    }
    return true
  }
}
