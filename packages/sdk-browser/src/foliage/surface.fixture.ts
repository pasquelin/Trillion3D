// What the tests of the surfaces share: a tile's surface as the compiler writes it
// (`physics_cook/surface.rs`).

/** The bytes of a surface as the compiler writes them: its head, its floats, its ranks. */
export function surfaceBytes(
  positions: readonly number[],
  indices: readonly number[],
  version = 1,
) {
  const view = new DataView(new ArrayBuffer(16 + 4 * (positions.length + indices.length)))
  ;[0x46533354, version, positions.length / 3, indices.length / 3].forEach((word, k) =>
    view.setUint32(4 * k, word, true),
  )
  positions.forEach((value, k) => view.setFloat32(16 + 4 * k, value, true))
  indices.forEach((rank, k) => view.setUint32(16 + 4 * (positions.length + k), rank, true))
  return new Uint8Array(view.buffer)
}
