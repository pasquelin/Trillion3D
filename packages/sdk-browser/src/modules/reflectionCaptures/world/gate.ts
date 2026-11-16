import type { SlotGate } from '../../../session/world/worldModules.ts'
import type { EngineContext } from '../../../session/engine/types.ts'
import { slotGateRuns } from '../../../session/moduleGates.ts'

/**
 * THE REFLECTION CAPTURES MODULE'S WORD ON A WORLD'S IMAGES, one for the world's life, held with its
 * switches and handed by reference to every session it opens (`EngineContext.reflectionCapturesGate`),
 * so each reads it live (`reflectionCapturesRun`): whether the session may make the scene's
 * reflection captures (`drawn`) — written in place by the module's life alone (`createSlotLife`),
 * drawn before it, as the module is on by default. A switch over the captures' setting
 * `reflectionCaptures`: drawn, it decides, as it does in a session opened with none, one no world
 * opened. Not drawn, no capture is made whatever it says — the lighting reads none, the lit key
 * captureless —, the captures' row of the pass slots wants no image and a page's ask to capture
 * again draws nothing; the scene's captures stay declared.
 */
export const createReflectionCapturesGate = (): SlotGate => ({ drawn: true })

/** Whether the reflection captures module runs for the session of `context`: its world's word
 *  (`reflectionCapturesGate`), read live — on where no world opened the session. The one reading of
 *  the module's word, which the captures' row of the pass slots, their code's look at an image and
 *  the page's ask to capture again share. Allocation-free. */
export const reflectionCapturesRun = (context: Pick<EngineContext, 'reflectionCapturesGate'>) =>
  slotGateRuns(context.reflectionCapturesGate)
