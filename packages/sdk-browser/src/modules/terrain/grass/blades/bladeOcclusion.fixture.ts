// What the canopy's light tests share (`bladeOcclusion.test.ts`, `bladeLobe.test.ts`).
import assert from 'node:assert/strict'

export const near = (a: number, b: number, tolerance: number, what: string) =>
  assert.ok(Math.abs(a - b) <= tolerance, `${what}: ${a} against ${b}`)

export const eyeAt = (degrees: number) => {
  const e = (degrees * Math.PI) / 180
  return [0, Math.sin(e), -Math.cos(e)]
}

export const UP = [0, 1, 0]
