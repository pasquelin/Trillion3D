import type { DeformationLife, SlotGate } from '../../../session/world/worldModules.ts'

/**
 * THE DEFORMATION MODULE'S WORD ON A WORLD'S SESSIONS, one for the world's life, held with its
 * switches and handed by reference to every session it opens (`EngineContext.deformationGate`):
 * `drawn`, whether their models are drawn deformed — written in place by the module's life alone
 * (`createDeformationLife`), drawn before it. A session reads it as it is prepared and as a source
 * joins it, and follows a turn of it when told (`Engine.followDeformation`). Not drawn, a model is
 * drawn at its rest pose: no record, no result, no pass, and the deformation's code is never
 * fetched. A session opened with none, a measurement's, deforms.
 */
export const createDeformationGate = (): SlotGate => ({ drawn: true })

/**
 * The deformation module's life (`DeformationLife`), which its hooks start and stop: `gate` written
 * as the module runs, and `follow` told of each turn — the world's open session follows the word
 * (`Engine.followDeformation`), an image asked where it changed what is drawn —, which answers
 * whether a session was open to hear it. A start or a stop that finds the gate as it would leave it
 * tells nothing: the first start, as the world's modules are made, finds it on. A turn no session
 * heard — one was being prepared, having read the gate before the turn — is told again to the
 * session the world opens next (`opened`): a stop, it gives back what its preparation made; a
 * start, it deforms. A session opened with no turn unheard is told nothing.
 */
export function createDeformationLife(gate: SlotGate, follow: () => boolean): DeformationLife {
  let unheard = false
  const tell = () => void (unheard = !follow())
  const turn = (drawn: boolean) => {
    if (gate.drawn === drawn) return
    gate.drawn = drawn
    tell()
  }
  return {
    start: () => turn(true),
    stop: () => turn(false),
    opened() {
      if (unheard) tell()
    },
  }
}
