import assert from 'node:assert/strict'
import type { GltfDocument } from './document.ts'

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

/** A GLB file read by the container's rules alone, each rule asserted: the header, then the JSON
 *  and BIN chunks, each 4-aligned and padded as the format requires. */
export function readGlb(glb: Uint8Array) {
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

/** `values` rounded to float32, as an accessor stores them. */
export const asFloats = (values: ArrayLike<number>) => Array.from(Float32Array.from(values))
