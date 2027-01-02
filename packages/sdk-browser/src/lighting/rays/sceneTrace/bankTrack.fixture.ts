import type { AnimationBanks } from '../../../../../sdk-core/src/scene/core/animationBanks.ts'
import { createBankClock } from '../../../../../sdk-core/src/world/animation/engine.ts'

/** A joint's key of a bank: its translation, then its rotation. */
export type BankKey = readonly [number, number, number, number, number, number, number]

/** A track of one bake whose keys are `keys`, one list of joints a key, every inverse bind the identity. */
export function trackOfKeys(keys: readonly (readonly BankKey[])[]) {
  const joints = keys[0]!.length
  const inverse = Array.from({ length: joints }, () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]).flat()
  const decoded = {
    bakes: [{ joints, frames: keys.length, inverseAt: 0, keysAt: inverse.length, rate: 1 }],
    items: [
      {
        ...{ bake: 0, looping: true, position: 0, playRate: 1, minScreenSize: 0, mesh: 0 },
        bounds: new Float64Array(6),
      },
    ],
    pool: new Float32Array([...inverse, ...keys.flat(2)]),
  }
  const banks: AnimationBanks = { ...decoded, clock: createBankClock(decoded) }
  return { banks, item: 0, entry: 0, poseMark: 0 }
}
