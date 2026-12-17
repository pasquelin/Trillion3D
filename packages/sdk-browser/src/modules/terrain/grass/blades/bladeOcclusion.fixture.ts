// What the canopy's light tests share (`bladeOcclusion.test.ts`, `bladeLobe.test.ts`).
import { near as nearTo } from '../../../../../../math/src/float/near.fixture.ts'

/** Asserts `a` lies within `tolerance` of `b`. */
export const near = (a: number, b: number, tolerance: number, what: string) =>
  nearTo(a, b, what, tolerance)

export const eyeAt = (degrees: number) => {
  const e = (degrees * Math.PI) / 180
  return [0, Math.sin(e), -Math.cos(e)]
}

export const UP = [0, 1, 0]
