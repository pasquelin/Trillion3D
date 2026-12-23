import { TAU } from '../../../../../../math/src/constants.ts'
import { BLOOM_PASS } from '../../../../diagnostic/time/stage/passLabels.ts'
import { retire } from '../../../../gpu/core/frameRetire.ts'
import { writtenStorage } from '../../../../gpu/core/storageBuffer.ts'
import { transformLineOf } from './convolutionPrograms.ts'
import type { ConvolutionPlan } from './plan.ts'

/**
 * @internal The factors of a Fourier transform of `n` values, computed once in double precision on the CPU:
 * the transform of a line reads `exp(−2πi k / n)` for k from 0 to n/2 − 1, and a transform of a
 * shorter line reads every `n / length`-th of them. A table is exact to the float, where the
 * device's own sine and cosine of an angle are good to a few parts in a million, which a halo a
 * hundred thousandth of the centre's light would drown in.
 * @returns the real and imaginary part of each factor, interleaved.
 */
export function twiddleTable(n: number) {
  const table = new Float32Array(n)
  for (let k = 0; k < n / 2; k++) {
    const angle = (-TAU * k) / n
    table[2 * k] = Math.cos(angle)
    table[2 * k + 1] = Math.sin(angle)
  }
  return table
}

/** A convolution's table of factors (`createFactors`). */
export type Factors = ReturnType<typeof createFactors>

/**
 * A convolution's table of factors (`twiddleTable`) on the device: the one of the line it transforms,
 * made at its first ask and replaced when the line moves. One no longer read is retired with the
 * frame that may still name it.
 */
export function createFactors(device: GPUDevice) {
  let held: GPUBuffer | undefined,
    heldLine = 0
  const drop = () => {
    if (held) retire(device, held)
    held = undefined
  }
  return {
    /** The table for the line of `plan`. */
    of(plan: ConvolutionPlan) {
      const line = transformLineOf(plan)
      if (held && heldLine === line) return held
      drop()
      heldLine = line
      return (held = writtenStorage(device, BLOOM_PASS, twiddleTable(line)))
    },
    dispose: drop,
  }
}
