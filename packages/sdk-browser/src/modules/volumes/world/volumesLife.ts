import type { VolumesLife } from '../../../session/world/worldModules.ts'
import type { VolumesGate } from './gate.ts'

/**
 * The life of a world's heterogeneous volumes (`VolumesLife`), which the volumes module's hooks
 * start and stop: `gate` written as the module runs, and `turned` told of each turn with the word
 * it took — the world asks its open session an image, which draws the volumes its store declares
 * as they stand, their code asked where the image wants it; the module stopped, that session gives
 * back all it holds of them first (`Engine.releasePassSlot`). A start or a stop that finds the gate
 * as it would leave it tells nothing: the first start, as the world's modules are made, finds it
 * on. A session opened while the module is off is told so, as a stop would (`opened`): its
 * preparation may have drawn before the stop reached it.
 */
export function createVolumesLife(gate: VolumesGate, turned: (drawn: boolean) => void): VolumesLife {
  const turn = (drawn: boolean) => {
    if (gate.drawn === drawn) return
    gate.drawn = drawn
    turned(drawn)
  }
  return {
    start: () => turn(true),
    stop: () => turn(false),
    opened() {
      if (!gate.drawn) turned(false)
    },
  }
}
