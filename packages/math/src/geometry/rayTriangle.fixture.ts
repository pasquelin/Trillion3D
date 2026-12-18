// A ray through the edge two triangles share, for the watertight test's twins
// (`rayTriangle.test.ts`, the shader's in `packages/sdk-browser`): the case of `SHARED_EDGE` in
// `packages/math/rust/src/golden/ray_triangle.rs`.

/** A quad of four corners off any plane, split on its diagonal from corner 0 to corner 2. */
export const QUAD = [
  [-0.9091601329432615, -0.2543543773956385, 1.0659791115047312],
  [-0.08907293998127463, -1.0489022652846307, -0.9003726387863851],
  [-0.5629400827749353, -1.3339711983380704, -0.05393046795107903],
  [1.5906251462132786, 1.6368324065752478, -1.7577426898096422],
]
/** The quad's two halves, sharing its diagonal. */
export const HALVES = [
  [QUAD[0]!, QUAD[1]!, QUAD[2]!],
  [QUAD[0]!, QUAD[2]!, QUAD[3]!],
]
/** A ray through a point of the diagonal along which each half's test, taken apart by the edges'
 *  triple products (Möller and Trumbore's), rounds the point out of its triangle. */
export const ORIGIN = [0.09045789488146738, 0.32583927285197944, 11.380658823242717]
export const DIRECTION = [-0.05992284453469947, -0.13591345839221222, -0.9889068634258429]
