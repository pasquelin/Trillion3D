/**
 * THE GLTF 2.0 DOCUMENT AN EXPORT WRITES, and the one binary buffer its accessors and images view.
 *
 * The writer lays every run of numbers in one buffer, each in a buffer view of its own that starts
 * on a 4-byte boundary (every component type it stores is at most 4 bytes wide, so every accessor
 * is aligned to its component), and lists the extensions a writer used. An image is listed when
 * its texture is met and its bytes, encoded off the walk, are laid at `finish`, after the
 * geometry: the document's ranks never wait for an encoder.
 */
import { alignUp } from '../../../../../math/src/scalar/integers.ts'
import type { ClipEvent } from '../../../../../sdk-core/src/world/animation/clip.ts'
import type { TableChannel } from '../../../../../sdk-core/src/scene/core/tableMotion.ts'

/** One node of the document: its name, local transform and what it carries. */
export interface GltfNode {
  name?: string
  translation?: number[]
  rotation?: number[]
  scale?: number[]
  matrix?: number[]
  mesh?: number
  /** Its mesh's morph weights, where they differ from the mesh's own. */
  weights?: number[]
  skin?: number
  camera?: number
  children?: number[]
  extras?: Record<string, unknown>
  extensions?: Record<string, unknown>
}

/** One primitive of a mesh: its attributes, its morph targets, its indices, its material and how
 *  it is drawn. */
export interface GltfPrimitive {
  attributes: Record<string, number>
  /** Per morph target, the accessor of each list's displacements by semantic. */
  targets?: Record<string, number>[]
  indices?: number
  material?: number
  mode?: number
}

/** One mesh: its primitives, its morph weights, its targets' names (`extras.targetNames`). */
export interface GltfMesh {
  name?: string
  primitives: GltfPrimitive[]
  weights?: number[]
  extras?: { targetNames: string[] }
}

/** One typed run of elements in a buffer view. */
export interface GltfAccessor {
  bufferView: number
  componentType: number
  normalized?: boolean
  count: number
  type: string
  min?: number[]
  max?: number[]
}

/** One image, its bytes in a buffer view once they are encoded. */
export interface GltfImage {
  name?: string
  bufferView?: number
  mimeType?: string
}

/** One animation (`animations.ts`): a sampler and a channel per track written, and its clip's
 *  events (`extras.events`, `Clip.events`'s layout: a name, a time and a window's `duration`). */
export interface GltfAnimation {
  /** Its clip's name (`Clip.name`); none for a clip of no name. */
  name?: string
  /** One sampler a channel: the accessors of its key times (`input`, in seconds) and of its values
   *  (`output`), and how a value goes from one key to the next. */
  samplers: { input: number; output: number; interpolation: TableChannel['interpolation'] }[]
  /** What each sampler moves: the node (its rank) and the part of it a track drives; none for the
   *  one that only keeps the clip's length — a clip of events alone —, which moves nothing: the
   *  compiler keeps its last key as the clip's length, other readers skip it. */
  channels: { sampler: number; target: { node?: number; path: TableChannel['path'] } }[]
  /** Its clip's events, by the clip's order (`Clip.events`), which the compiler reads back; none
   *  for a clip without any. */
  extras?: { events: ClipEvent[] }
}

/** A glTF 2.0 document as an export writes it (`exportGltf`): plain JSON. */
export interface GltfDocument {
  asset: { version: '2.0'; generator: string }
  scene?: number
  scenes?: { nodes?: number[] }[]
  nodes?: GltfNode[]
  meshes?: GltfMesh[]
  materials?: Record<string, unknown>[]
  textures?: { sampler: number; source: number; name?: string }[]
  images?: GltfImage[]
  samplers?: { magFilter?: number; minFilter?: number; wrapS: number; wrapT: number }[]
  skins?: { joints: number[]; inverseBindMatrices: number }[]
  cameras?: Record<string, unknown>[]
  animations?: GltfAnimation[]
  accessors?: GltfAccessor[]
  bufferViews?: { buffer: 0; byteOffset: number; byteLength: number; target?: number }[]
  buffers?: { byteLength: number; uri?: string }[]
  extensionsUsed?: string[]
  extensions?: Record<string, unknown>
}

/** The typed arrays an accessor is written from. */
type StoredNumbers = Int8Array | Uint8Array | Int16Array | Uint16Array | Uint32Array | Float32Array

/** The glTF component type of each typed array the writer stores. */
const COMPONENTS = new Map<unknown, number>([
  [Int8Array, 5120],
  [Uint8Array, 5121],
  [Int16Array, 5122],
  [Uint16Array, 5123],
  [Uint32Array, 5125],
  [Float32Array, 5126],
])
/** The element type of each width. */
const TYPES: Record<number, string> = { 1: 'SCALAR', 2: 'VEC2', 3: 'VEC3', 4: 'VEC4', 16: 'MAT4' }
/** The buffer view targets of vertex attributes and of index lists. */
export const ARRAY_BUFFER = 34962,
  ELEMENT_ARRAY_BUFFER = 34963

/** The lowest and highest of each of `width` components over `values`. */
function bounds(values: StoredNumbers, width: number) {
  const min = Array.from(values.subarray(0, width)),
    max = [...min]
  for (let at = width; at < values.length; at += width)
    for (let c = 0; c < width; c++) {
      const v = values[at + c]
      if (v < min[c]) min[c] = v
      if (v > max[c]) max[c] = v
    }
  return { min, max }
}

/** Builds one document and its buffer. */
export class GltfWriter {
  readonly json: GltfDocument = {
    asset: { version: '2.0', generator: 'Trillion3D' },
    scene: 0,
    scenes: [{ nodes: [] }],
    nodes: [],
    meshes: [],
    materials: [],
    textures: [],
    images: [],
    samplers: [],
    skins: [],
    cameras: [],
    animations: [],
    accessors: [],
    bufferViews: [],
  }
  private readonly parts: Uint8Array<ArrayBuffer>[] = []
  private length = 0
  private readonly used = new Set<string>()
  private readonly encoding: [GltfImage, Promise<Uint8Array<ArrayBuffer>>][] = []
  private readonly extensions: Record<string, unknown> = {}

  /** A buffer view of `bytes`, laid on a 4-byte boundary; `target` for vertex and index runs. */
  view(bytes: Uint8Array<ArrayBuffer>, target?: number) {
    const views = this.json.bufferViews!
    views.push({ buffer: 0, byteOffset: this.length, byteLength: bytes.byteLength, target })
    this.parts.push(bytes)
    const padding = alignUp(bytes.byteLength, 4) - bytes.byteLength
    if (padding) this.parts.push(new Uint8Array(padding))
    this.length += bytes.byteLength + padding
    return views.length - 1
  }
  /** An accessor of `values`, `width` components an element, in a view of its own; with `bounded`,
   *  its `min` and `max` (what a position requires). `values` is the writer's from then on. */
  accessor(
    values: StoredNumbers,
    width: number,
    target?: number,
    bounded = false,
    normalized = false,
  ) {
    const bytes = new Uint8Array(values.buffer as ArrayBuffer, values.byteOffset, values.byteLength)
    const accessor: GltfAccessor = {
      bufferView: this.view(bytes, target),
      componentType: COMPONENTS.get(values.constructor)!,
      count: values.length / width,
      type: TYPES[width],
      ...(normalized && { normalized }),
      ...(bounded && bounds(values, width)),
    }
    return this.json.accessors!.push(accessor) - 1
  }
  /** An image whose bytes `encoded` gives, laid in a view at `finish`. */
  image(encoded: Promise<Uint8Array<ArrayBuffer>>, mimeType: string, name: string) {
    const image: GltfImage = { ...(name && { name }), mimeType }
    this.encoding.push([image, encoded])
    return this.json.images!.push(image) - 1
  }
  /** Declares `extension` used by the document. */
  use(extension: string) {
    this.used.add(extension)
  }
  /** The document-level object of `extension` (`KHR_lights_punctual`'s light list), made on first
   *  need and declared used. */
  extension<T extends object>(extension: string, made: () => T): T {
    this.use(extension)
    return (this.extensions[extension] ??= made()) as T
  }
  /** The document and its buffer, every image's bytes laid in order and every empty list left out
   *  (glTF lists hold at least one entry). */
  async finish() {
    for (const [image, encoded] of this.encoding) image.bufferView = this.view(await encoded)
    const json = this.json as unknown as Record<string, unknown>
    for (const [key, value] of Object.entries(json))
      if (Array.isArray(value) && value.length === 0) delete json[key]
    if (this.used.size) this.json.extensionsUsed = [...this.used].sort()
    if (Object.keys(this.extensions).length) this.json.extensions = this.extensions
    const bin = new Uint8Array(await new Blob(this.parts).arrayBuffer())
    if (this.length) this.json.buffers = [{ byteLength: this.length }]
    return { json: this.json, bin }
  }
}
