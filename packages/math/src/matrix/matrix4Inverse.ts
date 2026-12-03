/**
 * `out = m⁻¹` by cofactors. An exactly zero determinant yields the zero matrix: the caller that
 * must distinguish this case tests the determinant, never the output. It is an exact zero
 * determinant that sets this threshold, not the engine singularity rule (`singular.ts`), which only
 * applies where a normal is transported. The sixteen inputs are read before the first write, so
 * `out` may be `m`, or share its buffer.
 *
 * The output is an owned `Float64Array`, like that of the product: an inverse is an input to a
 * product, and both must write into the same buffer type. The input remains an arbitrary read — a
 * host matrix is inverted once per frame, where the product runs by the thousand.
 *
 * Entry (row i, column j) of the inverse is the cofactor of entry (row j, column i) of `m` over the
 * determinant: the 3×3 minor left by deleting row j and column i, signed + where i + j is even. The
 * letters are `m` in order, a column of four at a time. Each `c` is six terms, one entry from each
 * of three rows, the two upper ones multiplied first, summed in this one fixed order: floating-point
 * addition is not associative, so the order is part of the output's bits. In one body, no loop nor
 * scratch: the optimiser finds each product shared between cofactors once (150 to 26 ns,
 * measured). Its entries are read from one kind of array whatever its callers hold — an input of
 * another kind than `Float64Array` read into doubles first (`doublesOf`), the same numbers —: read
 * past four kinds, each double came back boxed.
 */
export function invertMatrix4(out: Float64Array, input: ArrayLike<number>) {
  const s = input instanceof Float64Array ? input : doublesOf(input)
  const a = s[0]
  const b = s[1]
  const c = s[2]
  const d = s[3]
  const e = s[4]
  const f = s[5]
  const g = s[6]
  const h = s[7]
  const i = s[8]
  const j = s[9]
  const k = s[10]
  const l = s[11]
  const m = s[12]
  const n = s[13]
  const o = s[14]
  const p = s[15]
  const c0 = j * o * h - n * k * h + n * g * l - f * o * l - j * g * p + f * k * p
  const c1 = -(j * o * d) + n * k * d - n * c * l + b * o * l + j * c * p - b * k * p
  const c2 = f * o * d - n * g * d + n * c * h - b * o * h - f * c * p + b * g * p
  const c3 = -(f * k * d) + j * g * d - j * c * h + b * k * h + f * c * l - b * g * l
  const c4 = -(i * o * h) + m * k * h - m * g * l + e * o * l + i * g * p - e * k * p
  const c5 = i * o * d - m * k * d + m * c * l - a * o * l - i * c * p + a * k * p
  const c6 = -(e * o * d) + m * g * d - m * c * h + a * o * h + e * c * p - a * g * p
  const c7 = e * k * d - i * g * d + i * c * h - a * k * h - e * c * l + a * g * l
  const c8 = i * n * h - m * j * h + m * f * l - e * n * l - i * f * p + e * j * p
  const c9 = -(i * n * d) + m * j * d - m * b * l + a * n * l + i * b * p - a * j * p
  const c10 = e * n * d - m * f * d + m * b * h - a * n * h - e * b * p + a * f * p
  const c11 = -(e * j * d) + i * f * d - i * b * h + a * j * h + e * b * l - a * f * l
  const c12 = -(i * n * g) + m * j * g - m * f * k + e * n * k + i * f * o - e * j * o
  const c13 = i * n * c - m * j * c + m * b * k - a * n * k - i * b * o + a * j * o
  const c14 = -(e * n * c) + m * f * c - m * b * g + a * n * g + e * b * o - a * f * o
  const c15 = e * j * c - i * f * c + i * b * g - a * j * g - e * b * k + a * f * k
  // The determinant, read from the four cofactors of column 0; an exactly singular matrix gives zeros.
  const determinant = a * c0 + b * c4 + c * c8 + d * c12
  if (determinant === 0) return out.fill(0, 0, 16)
  const r = 1 / determinant
  out[0] = c0 * r
  out[1] = c1 * r
  out[2] = c2 * r
  out[3] = c3 * r
  out[4] = c4 * r
  out[5] = c5 * r
  out[6] = c6 * r
  out[7] = c7 * r
  out[8] = c8 * r
  out[9] = c9 * r
  out[10] = c10 * r
  out[11] = c11 * r
  out[12] = c12 * r
  out[13] = c13 * r
  out[14] = c14 * r
  out[15] = c15 * r
  return out
}

/** Scratch: an input of another kind than `Float64Array`, read as doubles (`doublesOf`). */
const doubles = /* @__PURE__ */ new Float64Array(16)

/** The sixteen first numbers of `input` in `doubles`, each as it reads — a missing one NaN —: the
 *  one array kind the inverse reads. The input is read whole before the inverse writes, so it may
 *  share the output's buffer. */
function doublesOf(input: ArrayLike<number>) {
  for (let k = 0; k < 16; k++) doubles[k] = input[k]
  return doubles
}
