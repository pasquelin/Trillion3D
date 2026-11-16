import { PALETTE_FLOATS } from '../../../../sdk-core/src/world/animation/engine.ts'
import { f32Up } from '../../../../math/src/float/bits.ts'
import { length3 } from '../../../../math/src/vector/vector.ts'

/**
 * WHERE A SKIN'S VERTICES LIE UNDER A PALETTE, a box in the palette's space (the one its joints carry
 * the rest vertices into, the clusters' boxes' own): the joints' rest balls (`reach`, four floats a
 * joint, centre then radius, the compiler's: a vertex a joint weighs lies in its ball where its page
 * decodes it, whatever the grid's cell — `drawn_balls` —, the rule `paletteReach` reads them by too)
 * carried by their joints. A vertex `v` of joint `j`'s ball goes to
 * `M·v`, within `‖L‖·r ≤ ‖L‖_F·r` of `M·c` (`L` the linear part); a skinned vertex is the blend of
 * those its weights name, normalised by their total (`deformSkin`), so it lies in the hull of
 * their balls, and in the box of every posed ball. The box is grown past the GPU's single-precision
 * blend — four products and adds a joint, four joints, the total's division: a dozen roundings of the
 * largest sum of magnitudes it adds, `U` — by `2^-18·U`, and rounded outward to single precision.
 */

/** The growth past the GPU's roundings, a share of the largest magnitude a blend adds (`U`). */
const BLEND_ROUNDING = 2 ** -18

/** f32 below or at `value`: the greatest float32 not above it. */
const f32Down = (value: number) => -f32Up(-value)

/** The posed balls' box as `posedBallBox` joins them, `lo.xyz, hi.xyz`, then the largest sum of
 *  magnitudes a dot of their joints adds (`U`): doubles, the numbers' own precision. */
const joined = new Float64Array(7)

/**
 * @internal The box of joints `0..joints` of the palette at `at` of `palette` over their rest balls `reach`,
 * written as `lo.xyz, hi.xyz` at `out[o..o+6]`. The balls stop at the highest joint that weighs a
 * vertex (`joint_balls`): a joint past them moves none, as `paletteReach` reads them. Returns false,
 * `out` untouched, where it bounds nothing: no ball, a palette or a ball that is not finite.
 */
export function posedBallBox(
  palette: ArrayLike<number>,
  at: number,
  joints: number,
  reach: ArrayLike<number>,
  out: Float32Array,
  o = 0,
) {
  const balls = Math.min(joints, Math.floor(reach.length / 4))
  if (!(balls > 0)) return false
  joined.fill(Infinity, 0, 3)
  joined.fill(-Infinity, 3, 6)
  joined[6] = 0
  for (let j = 0; j < balls; j++)
    if (!joinPosedBall(palette, at + j * PALETTE_FLOATS, reach, j * 4)) return false
  const grow = joined[6] * BLEND_ROUNDING
  out[o] = f32Down(joined[0] - grow)
  out[o + 1] = f32Down(joined[1] - grow)
  out[o + 2] = f32Down(joined[2] - grow)
  out[o + 3] = f32Up(joined[3] + grow)
  out[o + 4] = f32Up(joined[4] + grow)
  out[o + 5] = f32Up(joined[5] + grow)
  return true
}

/** Joins into `joined` the ball at `reach[q..q+4]` carried by the joint at `palette[m..]`. Returns
 *  false, `joined` untouched, where the joint carries it nowhere finite or it has no size the
 *  compiler could give. */
function joinPosedBall(palette: ArrayLike<number>, m: number, reach: ArrayLike<number>, q: number) {
  const cx = reach[q],
    cy = reach[q + 1],
    cz = reach[q + 2],
    r = reach[q + 3]
  // Row k of the joint: its three linear terms, then its translation (`deformJoint`'s column k).
  const a0 = palette[m],
    a1 = palette[m + 1],
    a2 = palette[m + 2],
    t0 = palette[m + 3]
  const b0 = palette[m + 4],
    b1 = palette[m + 5],
    b2 = palette[m + 6],
    t1 = palette[m + 7]
  const d0 = palette[m + 8],
    d1 = palette[m + 9],
    d2 = palette[m + 10],
    t2 = palette[m + 11]
  const px = a0 * cx + a1 * cy + a2 * cz + t0,
    py = b0 * cx + b1 * cy + b2 * cz + t1,
    pz = d0 * cx + d1 * cy + d2 * cz + t2
  const frobenius = Math.sqrt(
    a0 * a0 + a1 * a1 + a2 * a2 + b0 * b0 + b1 * b1 + b2 * b2 + d0 * d0 + d1 * d1 + d2 * d2,
  )
  const radius = frobenius * r
  // A ball the joint carries nowhere finite, or one of no size the compiler could give: no bound.
  if (!(radius >= 0) || !Number.isFinite(px + py + pz + radius)) return false
  joined[0] = Math.min(joined[0], px - radius)
  joined[1] = Math.min(joined[1], py - radius)
  joined[2] = Math.min(joined[2], pz - radius)
  joined[3] = Math.max(joined[3], px + radius)
  joined[4] = Math.max(joined[4], py + radius)
  joined[5] = Math.max(joined[5], pz + radius)
  // The largest sum of magnitudes a dot of this joint adds over a vertex of its ball.
  const size = length3(cx, cy, cz) + r
  joined[6] = Math.max(joined[6], frobenius * size + length3(t0, t1, t2))
  return true
}

/**
 * The box a skin's vertices lie in under the palette at `at` (`posedBallBox`, over `reach.joints`)
 * joined with the box of those no joint moves (`reach.still`, the compiler's `lo.xyz, hi.xyz`, `[]`
 * for none: the blend leaves a vertex whose weights total zero where it lies, in no joint's ball —
 * `drawn_balls`), written at `out[o..o+6]`. Returns false, `out` untouched, where it bounds
 * nothing: no `still` — a record older than it, whose vertices of no weight are not known —, one
 * that is not a box of finite bounds, or no posed box.
 */
export function posedSkinBox(
  palette: ArrayLike<number>,
  at: number,
  joints: number,
  reach: { joints: ArrayLike<number>; still?: ArrayLike<number> },
  out: Float32Array,
  o = 0,
) {
  const still = reach.still
  if (!still || (still.length !== 0 && still.length !== 6)) return false
  for (let k = 0; k < still.length; k++) if (!Number.isFinite(still[k])) return false
  if (!posedBallBox(palette, at, joints, reach.joints, out, o)) return false
  if (still.length) joinBox(out, o, still, 0)
  return true
}

/** Joins box `b` (at `bo`) into box `a` (at `ao`), each `lo.xyz, hi.xyz`. */
export function joinBox(a: Float32Array, ao: number, b: ArrayLike<number>, bo: number) {
  for (let k = 0; k < 3; k++) {
    a[ao + k] = Math.min(a[ao + k], b[bo + k])
    a[ao + 3 + k] = Math.max(a[ao + 3 + k], b[bo + 3 + k])
  }
}
