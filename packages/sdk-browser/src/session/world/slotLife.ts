import type { SlotLife } from './worldModules.ts'

/** A module's word on a world's sessions, one for the world's life and read live by every session
 *  it opens: whether they draw what the module's row of the pass slots draws (the volumes' gate,
 *  the decals'). */
interface SlotGate {
  drawn: boolean
}

/**
 * The life of a module behind a row of the renderer's pass slots (`SlotLife`) — the path tracer's,
 * the heterogeneous volumes', the decals', the subsurface scattering's —, which its hooks start and
 * stop: `gate` written as the module runs, and `turned` told of each turn with the word it took —
 * the world asks its open session an image, which draws what the session's store declares as it
 * stands, the row's code asked where the image wants it; the module stopped, that session gives
 * back all the code holds first (`Engine.releasePassSlot`, `slotTurned`). A start or a stop that
 * finds the gate as it would leave it tells nothing: the first start, as the world's modules are
 * made, finds on the gate of a module on by default. A session opened while the module is off is
 * told so, as a stop would (`opened`): its preparation may have drawn, or asked programs, before
 * the stop reached it. What the session's store declares stays declared whatever it says.
 */
export function createSlotLife(gate: SlotGate, turned: (drawn: boolean) => void): SlotLife {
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
