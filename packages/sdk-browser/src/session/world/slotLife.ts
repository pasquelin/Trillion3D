import type { SlotGate, SlotLife } from './worldModules.ts'

/**
 * The life of a module behind a row of the renderer's pass slots (`SlotLife`) — the path tracer's,
 * the heterogeneous volumes', the decals', the subsurface scattering's —, which its hooks start and
 * stop: `gate` written as the module runs, and `turned` told of each turn with the word it took —
 * the world asks its open session an image, which draws what the session's store declares as it
 * stands, the row's code asked where the image wants it; the module stopped, that session gives
 * back all the code holds first (`Engine.releasePassSlot`, `slotTurned`). A start or a stop that
 * finds the gate as it would leave it tells nothing: the first start, as the world's modules are
 * made, finds on the gate of a module on by default. A session opened while the module is off is
 * told so, as a stop would (`opened`, `turned`'s second word): its preparation may have drawn, or
 * asked programs, before the stop reached it, and read the gate as it stands. What the session's
 * store declares stays declared whatever it says. The light profiles', the light functions' and the
 * rect light pictures' lives are ones too, with no row: their atlases are filled by the renderer's
 * own frame, and so is the virtual textures' streaming, which the renderer's frame and the seat on
 * the texture pages run, and the baked light, whose lightmap the frame reads; `turned` has the
 * session follow the word (`Engine.followLightProfiles`, `Engine.followLightFunctions`,
 * `Engine.followRectLightPictures`, `Engine.followVirtualTextures`, `Engine.followBakedLight`,
 * `followTurned`).
 */
export function createSlotLife(
  gate: SlotGate,
  turned: (drawn: boolean, opened?: boolean) => void,
): SlotLife {
  const turn = (drawn: boolean) => {
    if (gate.drawn === drawn) return
    gate.drawn = drawn
    turned(drawn)
  }
  return {
    start: () => turn(true),
    stop: () => turn(false),
    opened() {
      if (!gate.drawn) turned(false, true)
    },
  }
}
