import { alignUp } from '../../../../../math/src/scalar/integers.ts'
import type { GltfDocument } from './document.ts'

/** The GLB header's magic (`glTF`), its version, and its two chunks' types (`JSON`, `BIN`). */
const MAGIC = 0x46546c67,
  VERSION = 2,
  JSON_CHUNK = 0x4e4f534a,
  BIN_CHUNK = 0x004e4942
/** The space a JSON chunk is padded with, as the binary container requires. */
const SPACE = 0x20

/** `bytes` padded to a 4-byte boundary with `fill`. */
function padded(bytes: Uint8Array, fill: number) {
  const length = alignUp(bytes.byteLength, 4)
  if (length === bytes.byteLength) return bytes
  const out = new Uint8Array(length).fill(fill)
  out.set(bytes)
  return out
}

/**
 * The binary container of glTF 2.0 (GLB): a 12-byte header, the JSON chunk padded with spaces,
 * then the buffer as the BIN chunk padded with zeros — none when the document has no buffer. Every
 * chunk starts on a 4-byte boundary.
 */
export function packGlb(json: GltfDocument, bin: Uint8Array) {
  const text = padded(new TextEncoder().encode(JSON.stringify(json)), SPACE)
  const data = bin.byteLength ? padded(bin, 0) : null
  const length = 12 + 8 + text.byteLength + (data ? 8 + data.byteLength : 0)
  const glb = new Uint8Array(length)
  const view = new DataView(glb.buffer)
  view.setUint32(0, MAGIC, true)
  view.setUint32(4, VERSION, true)
  view.setUint32(8, length, true)
  view.setUint32(12, text.byteLength, true)
  view.setUint32(16, JSON_CHUNK, true)
  glb.set(text, 20)
  if (data) {
    const at = 20 + text.byteLength
    view.setUint32(at, data.byteLength, true)
    view.setUint32(at + 4, BIN_CHUNK, true)
    glb.set(data, at + 8)
  }
  return glb
}
