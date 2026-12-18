import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'

/** Magic of a tile's surface, `T3SF` as a little-endian word. */
const SURFACE_MAGIC = 0x46533354
/** The version of a tile's surface this engine reads. */
const SURFACE_VERSION = 1
/** Bytes of the head: the magic, the version, the vertex count and the triangle count. */
const HEAD_BYTES = 16

/** A surface's bytes refused, naming why (`SURFACE_FORMAT`); `lasting` where the bytes are
 *  known to be the compiler's file — the same bytes are refused again whenever read, until the
 *  model is compiled anew (`details.lasting`) —, not where they may be something else in its
 *  place: a page a portal served, a body cut short. */
const refusal =
  (lasting: boolean) =>
  (why: string, details: Record<string, unknown> = {}) =>
    new EngineError('SURFACE_FORMAT', `A tile's surface ${why}: recompile the model.`, {
      ...details,
      ...(lasting && { lasting }),
    })

/**
 * THE SURFACE OF A COLLISION TILE as the compiler writes it (`physics_cook/surface.rs`): the
 * triangles the tile's collider is cooked from, each vertex once, in its primitive's object space.
 * Little-endian: a 16-byte head — magic `T3SF`, version, vertex count, triangle count —, three
 * floats a vertex, three ranks a triangle. Refused by name (`SURFACE_FORMAT`): another magic or
 * version, a length that is not its counts', a vertex that is not a finite number, a rank past the
 * vertices. A refusal is lasting (`details.lasting`) only where the caller knows the bytes for the
 * compiler's file (`proven`: their size the cook's): else they may be another answer in its place.
 */
export function readSurface(bytes: Uint8Array, proven = false) {
  const refused = refusal(proven)
  if (bytes.byteLength < HEAD_BYTES) throw refused('is shorter than its head')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const word = (at: number) => view.getUint32(at, true)
  if (word(0) !== SURFACE_MAGIC) throw refused('is no surface')
  if (word(4) !== SURFACE_VERSION)
    throw refused(`is of version ${word(4)}, not ${SURFACE_VERSION}`, { version: word(4) })
  const vertices = word(8),
    triangles = word(12)
  if (bytes.byteLength !== HEAD_BYTES + 12 * (vertices + triangles))
    throw refused('does not hold the vertices and triangles its head counts', {
      vertices,
      triangles,
    })
  const positions = new Float32Array(3 * vertices),
    indices = new Uint32Array(3 * triangles)
  for (let k = 0; k < positions.length; k++) {
    positions[k] = view.getFloat32(HEAD_BYTES + 4 * k, true)
    if (!Number.isFinite(positions[k]))
      throw refused('holds a vertex that is not a finite number', { vertex: Math.floor(k / 3) })
  }
  const first = HEAD_BYTES + 12 * vertices
  for (let k = 0; k < indices.length; k++) {
    indices[k] = word(first + 4 * k)
    if (indices[k] >= vertices)
      throw refused('names a vertex it does not hold', { rank: indices[k] })
  }
  return { positions, indices }
}
