/** Whether three pixels in turn alternate — a dot: `at(k)`, for `k` from -1 to 3, tells the level of the row's pixel `k`, and each of the
 *  three stands off the middle of its two neighbours by `levels` or more, one way then the other. */
export function alternates(at: (k: number) => number, levels: number) {
  let sign = 0
  for (let k = 0; k < 3; k++) {
    const bent = (at(k) - (at(k - 1) + at(k + 1)) / 2) * (k % 2 ? -1 : 1)
    if (Math.abs(bent) < levels || bent * sign < 0) return false
    sign = bent
  }
  return true
}
