/** Whether the probe weights `a` are `b`'s, each within a billionth. */
export const weightsNear = (a: readonly number[], b: readonly number[]) =>
  a.every((x, i) => Math.abs(x - b[i]!) < 1e-9)
