import type { SlotGate } from '../../../session/world/worldModules.ts'
import type { EngineContext } from '../../../session/engine/types.ts'
import { slotGateRuns } from '../../../session/moduleGates.ts'

/**
 * THE BOUNCE MODULE'S WORD ON A WORLD'S IMAGES, one for the world's life, held with its switches and
 * handed by reference to every session it opens (`EngineContext.bounceGate`), so each reads it live
 * (`bounceRuns`): whether the session's views may light their pixels by the light that bounces
 * (`drawn`) — written in place by the module's life alone (`createSlotLife`), drawn before it, as the
 * module is on by default. A switch over the `bounce` switch and the screen probes' settings: drawn,
 * they decide, as they do in a session opened with none, one no world opened. Not drawn, the session's
 * word on the bounce reads off whatever they say (`WebgpuBounceState.wanted`) — the image of
 * `bounce: false` —, the row of the pass slots wants no image and nothing of the bounce is held.
 */
export const createBounceGate = (): SlotGate => ({ drawn: true })

/** Whether the bounce module runs for the session of `context`: its world's word (`bounceGate`),
 *  read live — on where no world opened the session. The one reading of the module's word, which
 *  the session's word on the bounce (`WebgpuBounceState.wanted`, `bounceAsked`), the row of the pass
 *  slots and the reading of the code the renderer calls share. Allocation-free. */
export const bounceRuns = (context: Pick<EngineContext, 'bounceGate'>) =>
  slotGateRuns(context.bounceGate)
