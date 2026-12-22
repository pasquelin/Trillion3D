/**
 * Coplanar depth layers at render time.
 *
 * The compiler stacks the opaque surfaces that share a plane and writes one layer per cluster; the
 * engine stacks the placed objects whose faces share a plane and writes one layer per placement
 * (`sdk-browser/src/placement/coplanar/`), added to its clusters' at decode. Here that layer becomes
 * a depth offset in whole hardware units — units of the depth buffer's own last bit — applied
 * identically on every path: the integer offset every raster adds to the packed depth key
 * (`visKey`, from the decoded row's `depthBias`), the imprints' capture as the camera's. This file publishes the MAGNITUDE only; each
 * path applies the sign its own depth test needs, the engine drawing in reversed depth (nearer =
 * larger, `depthConvention.ts`). Nothing is computed per pixel, no vertex moves, and a cluster of
 * layer 0 draws exactly as it did before.
 *
 * Calibration. Two triangulations of one plane interpolate the same geometric depth, so the only
 * thing that separates them is float32 rounding. Measured on the `full-overlap` fixture — the two
 * quads with opposite diagonals — at 1280×720 over three camera angles (15°, 45° and 80° to the
 * surface) and three near/far ranges (0.1/100, 0.1/1000, 0.01/1000), the two meshes disagree by
 * at most **5 units** on any covered pixel, and by 2 or fewer on more than 99.9 % of them. One
 * layer step is 16 units: a margin of more than three times the worst case, still a relative shift
 * of 16 / 2²³ of the depth value itself, which is far below the distance between any two distinct
 * surfaces (under a tenth of a millimetre at a hundred metres on a 0.1–1000 range).
 *
 * The step was then checked on the scene itself, on the city floor of Emerald Square through the
 * WebGPU path: 8, 16, 32 and 64 units give the same image from 16 upwards on the ground the stage
 * marked (16 vs 32 and 32 vs 64 differ by no pixel at all), while above 16 the bias starts to lift
 * the marked surface over its neighbours — 94 pixels at 32 and 185 more at 64, higher up the image,
 * outside the coplanar ground. Sixteen is the smallest step that dominates the noise without
 * reaching surfaces that legitimately sit above.
 */

/** Hardware depth units one layer moves a cluster towards the camera. See the calibration above. */
export const DEPTH_LAYER_BIAS_UNITS = 16
/**
 * The share of a pixel's depth step one layer adds to its units, the slope term of a hardware depth
 * bias: two triangulations of one plane reach the same pixel at depths a rasterizer interpolates from
 * corners snapped to its subpixel grid (8 bits, 1/256 of a pixel), so on a tilted plane their depths
 * part by up to the depth the plane moves over a few 256ths of a pixel — measured on two sheets
 * crossed in one plane at 0.2 and 0.4 rad (`tests/gpu/visibility/coplanar-order.gpu.ts`): up to 21
 * units at a step of 5779 units a pixel, 1/275 of it, past the 16 units alone. Twice the grid's step,
 * 1/128 of the pixel's depth step: never a visible lift (a 128th of what the plane moves across one
 * pixel), and none on a face seen square-on, whose step is nought.
 */
export const DEPTH_LAYER_SLOPE_SHARE = 1 / 128
/** The layer a line draws on: its segments lie in the faces they outline (a wireframe, the edges of
 *  a shape), and one layer step lifts them over those faces — a step the calibration above set to
 *  dominate float rounding, never enough to reach a surface that sits above. Where the engine
 *  stacked placed objects in one plane, a line's placement takes the deepest layer they hold
 *  (`sdk-browser/src/placement/coplanar/`): this step still lifts it over every face it lies on, their
 *  stack stopping this step short of `MAX_DEPTH_LAYER` so that it fits over the deepest. */
export const LINE_DEPTH_LAYER = 1
/** The layer the transparent passes draw on: a glass, a decal or a water sheet lying exactly on an
 *  opaque face is drawn over it — a transparent surface never enters the compiler's stage, so its
 *  pages carry layer 0 —, one layer step over float rounding between the opaque raster and its
 *  own, never enough to reach a surface that sits above. */
export const TRANSPARENT_DEPTH_LAYER = 1
/** Layers live in four bits of the cache, so the deepest stack the compiler can describe is 15. */
export const MAX_DEPTH_LAYER = 15

/** The coplanar layer slots `pages` ask: one more than the deepest layer they carry, 1 for none. */
export function depthLayerSlots(pages: readonly { depthLayer: number }[]) {
  let deepest = 0
  for (const rec of pages) if (rec.depthLayer > deepest) deepest = rec.depthLayer
  return 1 + Math.min(deepest, MAX_DEPTH_LAYER)
}

/** How many hardware units a layer moves a cluster TOWARDS the camera, as a magnitude: zero or
 *  more, never signed. Every path reads this one function and signs it for its own depth test. */
export function depthLayerUnits(layer: number | undefined) {
  if (!layer || !Number.isFinite(layer) || layer <= 0) return 0
  return Math.min(Math.floor(layer), MAX_DEPTH_LAYER) * DEPTH_LAYER_BIAS_UNITS
}
