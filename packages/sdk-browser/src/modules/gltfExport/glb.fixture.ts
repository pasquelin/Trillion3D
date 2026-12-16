import assert from 'node:assert/strict'
import { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import { BufferAttribute } from '../../../../sdk-core/src/world/buffer/attribute.ts'
import type { GltfAnimation, GltfDocument, GltfPrimitive } from './document.ts'
import type { GltfSkipped } from './context.ts'
import type { Clip } from '../../../../sdk-core/src/world/animation/engine.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { decodePng } from '../../../../sdk-node/src/image/png.mts'
import { Scene } from '../../session/world/scene.ts'

/** A quad of two triangles, its rest positions and normals alone. */
export function restQuad() {
  const g = new Geometry()
  g.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), 3),
  )
  g.setAttribute(
    'normal',
    new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), 3),
  )
  g.setIndex([0, 1, 2, 0, 2, 3])
  return g
}

/** The glTF document of a scene of one box per material of `worn`, and what the export skipped. */
export async function exported(...worn: Material[]) {
  const scene = new Scene()
  for (const m of worn) scene.add(object.mesh(geometry.box(1, 1, 1), m))
  const { glb, skipped } = await scene.exportGlb()
  return { ...readGlb(glb), skipped }
}

/** The decoded picture of image `rank` of `json`, from its view of `bin`. */
export function pictureOf(json: GltfDocument, bin: Uint8Array, rank: number) {
  const view = json.bufferViews![json.images![rank].bufferView!]
  return decodePng(bin.subarray(view.byteOffset, view.byteOffset + view.byteLength))
}

/** A quad of two triangles, its vertices given as each list holds them. */
export function quad() {
  const g = restQuad()
  g.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2))
  g.setAttribute(
    'color',
    new BufferAttribute(new Uint8Array([255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255]), 3, true),
  )
  g.setAttribute('wear', new BufferAttribute(new Float32Array([0, 1, 2, 3, 4, 5, 6, 7]), 2))
  return g
}

/** The typed array each glTF component type is read into. */
const READERS: Record<number, { new (b: ArrayBuffer, o: number, n: number): ArrayLike<number> }> = {
  5120: Int8Array,
  5121: Uint8Array,
  5122: Int16Array,
  5123: Uint16Array,
  5125: Uint32Array,
  5126: Float32Array,
}
const WIDTHS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }

/** A GLB file read by the container's rules, each rule asserted: the header, then the JSON and BIN
 *  chunks, each 4-aligned and padded as the format requires; and its document held to the glTF
 *  rules an export answers to (`assertValid`). */
export function readGlb(glb: Uint8Array) {
  const read = readChunks(glb)
  assertValid(read.json, read.bin)
  return read
}

/** The JSON and BIN chunks of `glb`, by the container's rules. */
function readChunks(glb: Uint8Array) {
  const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength)
  assert.equal(view.getUint32(0, true), 0x46546c67, 'magic glTF')
  assert.equal(view.getUint32(4, true), 2, 'version 2')
  assert.equal(view.getUint32(8, true), glb.byteLength, 'the header names the whole length')
  const jsonLength = view.getUint32(12, true)
  assert.equal(view.getUint32(16, true), 0x4e4f534a, 'the first chunk is JSON')
  assert.equal(jsonLength % 4, 0, 'the JSON chunk is 4-aligned')
  const text = new TextDecoder().decode(glb.subarray(20, 20 + jsonLength))
  assert.match(text, /^\{.*\} *$/s, 'the JSON chunk is padded with spaces')
  const json = JSON.parse(text) as GltfDocument
  const at = 20 + jsonLength
  if (at === glb.byteLength) return { json, bin: new Uint8Array(0) }
  const binLength = view.getUint32(at, true)
  assert.equal(view.getUint32(at + 4, true), 0x004e4942, 'the second chunk is BIN')
  assert.equal(binLength % 4, 0, 'the BIN chunk is 4-aligned')
  assert.equal(at + 8 + binLength, glb.byteLength, 'nothing follows the BIN chunk')
  const bin = glb.slice(at + 8, at + 8 + binLength)
  return { json, bin }
}

/** The numbers of accessor `rank`, each view and accessor bound checked against the buffer. */
export function accessorValues(json: GltfDocument, bin: Uint8Array, rank: number): number[] {
  const accessor = json.accessors![rank]
  const view = json.bufferViews![accessor.bufferView]
  const Reader = READERS[accessor.componentType]
  const width = WIDTHS[accessor.type]
  const size = (Reader as unknown as { BYTES_PER_ELEMENT: number }).BYTES_PER_ELEMENT
  assert.equal(view.byteOffset % 4, 0, 'every buffer view starts 4-aligned')
  assert.ok(view.byteOffset + view.byteLength <= json.buffers![0].byteLength)
  assert.equal(view.byteLength, accessor.count * width * size, 'the view holds the accessor whole')
  const copy = bin.slice(view.byteOffset, view.byteOffset + view.byteLength)
  return Array.from(new Reader(copy.buffer, 0, accessor.count * width))
}

/** The sets of each indexed semantic (`TEXCOORD`, `COLOR`, `JOINTS`, `WEIGHTS`) of `attributes`. */
function indexedSets(attributes: Record<string, number>) {
  const sets = new Map<string, number[]>()
  for (const semantic of Object.keys(attributes)) {
    const indexed = /^([A-Z]+)_(\d+)$/.exec(semantic)
    if (indexed) sets.set(indexed[1], [...(sets.get(indexed[1]) ?? []), Number(indexed[2])])
  }
  return sets
}

/** Every texture info under `value`: each object of a `…Texture` key, extensions included. */
function textureInfos(value: unknown, key = ''): { index: number; texCoord?: number }[] {
  if (typeof value !== 'object' || value === null) return []
  if (key.endsWith('Texture')) return [value as { index: number; texCoord?: number }]
  return Object.entries(value).flatMap(([k, v]) => textureInfos(v, k))
}

/** Whether each `width`-wide element of accessor `rank` has a unit first three, and a sign of ±1
 *  for a fourth: what glTF asks of a `NORMAL` and a `TANGENT` (`ACCESSOR_NON_UNIT`,
 *  `ACCESSOR_INVALID_SIGN`). */
function assertUnit(json: GltfDocument, bin: Uint8Array, rank: number, width: number) {
  const values = accessorValues(json, bin, rank)
  for (let at = 0; at < values.length; at += width) {
    const length = Math.hypot(values[at], values[at + 1], values[at + 2])
    assert.ok(Math.abs(length - 1) < 5e-5, `unit length, ${length} at ${at / width}`)
    if (width === 4) assert.ok(Math.abs(values[at + 3]) === 1, `sign ±1, ${values[at + 3]}`)
  }
}

/** The fewest vertices a primitive of each glTF mode reads, and the step their count grows by:
 *  points one by one, lines in pairs, a strip and a loop two at least, triangles in threes. */
const MODE_COUNTS: Record<number, [least: number, step: number]> = {
  0: [1, 1],
  1: [2, 2],
  2: [2, 1],
  3: [2, 1],
  4: [3, 3],
}

/** A primitive's vertices, its indices' or its positions' in order, of a count its mode reads
 *  whole, each index naming a vertex (`ACCESSOR_INDEX_OOB`). */
function assertCorners(json: GltfDocument, bin: Uint8Array, p: GltfPrimitive) {
  const vertices = json.accessors![p.attributes.POSITION].count
  const count = p.indices === undefined ? vertices : json.accessors![p.indices].count
  const [least, step] = MODE_COUNTS[p.mode ?? 4]
  assert.ok(count >= least && count % step === 0, `${count} vertices in mode ${p.mode ?? 4}`)
  if (p.indices !== undefined)
    assert.ok(
      accessorValues(json, bin, p.indices).every((i) => i < vertices),
      'indices name vertices',
    )
}

/** One primitive held to the rules: its lists of one count, its indexed semantics numbered from 0
 *  without a gap, its vertices read whole by its mode (`assertCorners`), its normals and tangents
 *  unit, its positions bounded, its material's maps naming sets it holds. */
function assertPrimitive(json: GltfDocument, bin: Uint8Array, p: GltfPrimitive) {
  assertCorners(json, bin, p)
  const counts = new Set(Object.values(p.attributes).map((a) => json.accessors![a].count))
  assert.equal(counts.size, 1, 'every list of a primitive has one count')
  for (const [semantic, sets] of indexedSets(p.attributes))
    assert.deepEqual(
      sets.sort((a, b) => a - b),
      [...sets.keys()],
      `${semantic}_n from 0 without a gap`,
    )
  if (p.attributes.NORMAL !== undefined) assertUnit(json, bin, p.attributes.NORMAL, 3)
  if (p.attributes.TANGENT !== undefined) assertUnit(json, bin, p.attributes.TANGENT, 4)
  for (const target of [p.attributes, ...(p.targets ?? [])])
    if (target.POSITION !== undefined) assert.ok(json.accessors![target.POSITION].min)
  const material = p.material === undefined ? undefined : json.materials![p.material]
  const uvs = indexedSets(p.attributes).get('TEXCOORD')?.length ?? 0
  for (const info of textureInfos(material)) {
    assert.ok(info.index < json.textures!.length, 'a texture info names a texture')
    assert.ok((info.texCoord ?? 0) < uvs, `TEXCOORD_${info.texCoord ?? 0} is held`)
  }
}

/** The glTF 2.0 rules an export answers to that a test reads without the validator: each
 *  primitive's (`assertPrimitive`), one target count across a mesh's primitives and its weights,
 *  each texture naming an image and a sampler, an element at least in an accessor, a byte in a
 *  view and a primitive in a mesh. */
function assertValid(json: GltfDocument, bin: Uint8Array) {
  for (const accessor of json.accessors ?? [])
    assert.ok(accessor.count >= 1, 'an accessor holds an element')
  for (const view of json.bufferViews ?? []) assert.ok(view.byteLength >= 1, 'a view holds a byte')
  for (const mesh of json.meshes ?? []) {
    assert.ok(mesh.primitives.length >= 1, 'a mesh holds a primitive')
    const targets = mesh.primitives[0].targets?.length ?? 0
    for (const p of mesh.primitives) {
      assert.equal(p.targets?.length ?? 0, targets, 'one target count across a mesh')
      assertPrimitive(json, bin, p)
    }
    assert.equal(mesh.weights?.length ?? 0, targets, 'a weight a target')
  }
  for (const texture of json.textures ?? []) {
    assert.ok(texture.source < json.images!.length, 'a texture names an image')
    assert.ok(texture.sampler < json.samplers!.length, 'a texture names a sampler')
  }
  for (const animation of json.animations ?? []) assertAnimation(json, bin, animation)
}

/** The element type of each animated path's output, and the elements of a key of it. */
const OUTPUTS = { translation: 'VEC3', rotation: 'VEC4', scale: 'VEC3', weights: 'SCALAR' }

/** One animation held to glTF's rules: a channel at least, each naming a sampler and a node that
 *  carries no `matrix` (glTF animates its parts alone: `ANIMATION_CHANNEL_TARGET_NODE_MATRIX`) or
 *  none (`target.node` undefined: a channel that moves nothing, which readers skip), one channel a
 *  node and path; each sampler's input bounded float times strictly increasing from 0 s
 *  or more, two at least for a cubic spline, its output as many elements as its keys ask — three a
 *  key for a cubic spline, the mesh's targets a key for its weights, one at least. */
function assertAnimation(json: GltfDocument, bin: Uint8Array, animation: GltfAnimation) {
  assert.ok(animation.channels.length > 0, 'an animation holds a channel')
  const targets = animation.channels.map(({ target }) => `${target.node} ${target.path}`)
  assert.equal(new Set(targets).size, targets.length, 'one channel a node and path')
  for (const { sampler, target } of animation.channels) {
    const { input, output, interpolation } = animation.samplers[sampler]
    const node = target.node === undefined ? undefined : json.nodes![target.node]
    assert.equal(node?.matrix, undefined, 'an animated node is posed by its parts')
    const keys = json.accessors![input]
    assert.deepEqual([keys.type, keys.componentType], ['SCALAR', 5126], 'float key times')
    assert.ok(keys.min && keys.max, 'an input is bounded')
    const times = accessorValues(json, bin, input)
    assert.ok(times[0] >= 0, 'key times from 0 s')
    assert.ok(
      times.every((t, i) => i === 0 || t > times[i - 1]),
      'strictly increasing',
    )
    assert.ok(keys.count >= (interpolation === 'CUBICSPLINE' ? 2 : 1), 'enough keys')
    const width = json.meshes?.[node?.mesh ?? -1]?.primitives[0].targets?.length
    const each =
      (target.path === 'weights' ? width! : 1) * (interpolation === 'CUBICSPLINE' ? 3 : 1)
    assert.ok(each > 0, 'an output holds an element a key')
    assert.equal(json.accessors![output].count, keys.count * each, 'an output for each key')
    assert.equal(json.accessors![output].type, OUTPUTS[target.path])
  }
}

/** `values` rounded to float32, as an accessor stores them. */
export const asFloats = (values: ArrayLike<number>) => Array.from(Float32Array.from(values))

/** What an export's `skipped` says of its clips and nodes, as `[name, reason, field]`. */
export const told = (skipped: readonly GltfSkipped[]) =>
  skipped.map(({ item, reason, field }) => [(item as Clip).name, reason, field ?? null])
