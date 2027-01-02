/** A flat grid of `n` × `n` quads on y = 0, two triangles each, facing up: a large static surface
 *  in one plane, as a ground or a sea is. */
export function flatGridDrawn(n: number) {
  const row = n + 1
  const positions = new Float32Array(row * row * 3)
  const normals = new Float32Array(positions.length)
  for (let v = 0; v < row * row; v++) {
    positions.set([v % row, 0, Math.floor(v / row)], v * 3)
    normals[v * 3 + 1] = 1
  }
  const indices = new Uint32Array(n * n * 6)
  for (let q = 0; q < n * n; q++) {
    const a = Math.floor(q / n) * row + (q % n)
    indices.set([a, a + row, a + 1, a + 1, a + row, a + row + 1], q * 6)
  }
  return { positions, normals, uvs: null, colors: null, indices }
}
