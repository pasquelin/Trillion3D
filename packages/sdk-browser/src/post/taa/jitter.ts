/**
 * Temporal-antialiasing jitter: where each frame samples its pixels, and the render
 * matrix that applies it.
 *
 * The pass shifts its projection by a fraction of a pixel each frame, on a Halton
 * sequence in bases 2 and 3, over a cycle whose length is a prime number: no power of two of the
 * frame index another random signal follows (a shadow ray's noise frame, a light's rank) beats with
 * it. Temporal accumulation turns that into supersampling. The shift is a translation in clip
 * space: it only reaches the matrix the raster, shading and blend read, never the engine camera —
 * selection, its planes and its screen-error threshold see none of this jitter.
 */
import { halton } from '../../../../math/src/sequence/halton.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { clipWindowMatrix4 } from '../../../../math/src/projection/clip.ts'
import { frustumPlanesFromMatrix } from '../../../../math/src/geometry/frustum/frustum.ts'

/** The jitter positions of a frame drawn at the display's size, before the prime: eight. */
const NATIVE_POSITIONS = 8
/** The shortest cycle: the fifth prime, eleven. */
const SHORTEST_CYCLE = 11

/** The smallest prime at or above `n`. */
function primeAtLeast(n: number) {
  for (let candidate = Math.max(2, Math.ceil(n)); ; candidate++) {
    let prime = true
    for (let d = 2; d * d <= candidate && prime; d++) prime = candidate % d !== 0
    if (prime) return candidate
  }
}

/**
 * Jitter phases of a frame drawn `render` pixels wide and shown `display` wide: eight positions
 * per display pixel's worth of render pixel, `8 · (display / render)²` rounded, so every display
 * pixel receives samples of its own, raised to the next prime from eleven — 11 at native size, 17
 * at three quarters, 37 at half.
 */
export const upscalePhases = (render: number, display: number) =>
  primeAtLeast(
    Math.max(Math.round(NATIVE_POSITIONS * Math.max(1, (display / render) ** 2)), SHORTEST_CYCLE),
  )

/** Cycle length at the display's size: eleven. */
export const TAA_SAMPLES = upscalePhases(1, 1)

/** The view's texture level offset: −0.3 added, −2 at least, quantised in 1024 steps over
 *  [−4, 4] so a small change of the render scale does not move every texture read. */
const MIP_BIAS_OFFSET = -0.3
const MIP_BIAS_MIN = -2
const MIP_BIAS_STEP = 8 / 1024

/**
 * Texture level offset of a frame drawn at `render` pixels per display row of `display`, the
 * automatic view mip bias under a temporal upscale: the material
 * pass's footprint is a render pixel, `log2(render / display)` (never above zero) brings it back to
 * a display pixel, and the offset of −0.3 sharpens what the accumulation resolves; at least −2,
 * quantised up to its step. `temporal` false, no temporal upscale: zero, since no accumulation
 * resolves the finer texels a negative offset would read.
 */
export function upscaleMipBias(render: number, display: number, temporal = true) {
  if (!temporal) return 0
  const footprint = Math.log2(render / display)
  const bias = Math.max(Math.min(footprint, 0) + MIP_BIAS_OFFSET, MIP_BIAS_MIN)
  return ceilDiv(bias, MIP_BIAS_STEP) * MIP_BIAS_STEP
}

/**
 * Pixel offset for cycle sample `sample` among `phases`, in the pixels the frame is drawn in and
 * centred: each component is in (−0.5, 0.5). Writes `out[0]` and `out[1]`.
 */
export function taaJitter(sample: number, out: Float64Array, phases = TAA_SAMPLES) {
  const index = (sample % phases) + 1
  out[0] = halton(index, 2) - 0.5
  out[1] = halton(index, 3) - 0.5
  return out
}

/**
 * `out` = `matrix`, a view-projection or a projection, shifted by `(jx, jy)` pixels of a frame
 * `width × height`: a translation added in clip space, `x += 2·jx/width · w`, `y += 2·jy/height · w`
 * (`clipWindowMatrix4` at scale one), so the first and second rows of the column-major matrix
 * receive the fourth multiplied by the offset. Zero jitter returns the matrix identical, bit for bit.
 */
export function jitterViewProjection(
  out: Float64Array,
  matrix: ArrayLike<number>,
  jx: number,
  jy: number,
  width: number,
  height: number,
) {
  return clipWindowMatrix4(out, matrix, 1, 1, (2 * jx) / width, (2 * jy) / height)
}

/** The matrix under `jitteredFrustumPlanes`. */
const WIDENED = /* @__PURE__ */ new Float64Array(16)

/**
 * `out` = the six planes of `matrix`'s frustum, half a pixel of a frame of `size` wider on each side: what holds
 * every image a jitter of half a pixel at most (`taaJitter`) draws of it. The same for each of them, so that what is
 * judged by the planes stands still as the camera does.
 */
export function jitteredFrustumPlanes(
  out: Float64Array,
  matrix: ArrayLike<number>,
  size: ArrayLike<number>,
) {
  const width = size[0]!,
    height = size[1]!
  clipWindowMatrix4(WIDENED, matrix, width / (width + 1), height / (height + 1), 0, 0)
  frustumPlanesFromMatrix(out, WIDENED)
  return out
}
