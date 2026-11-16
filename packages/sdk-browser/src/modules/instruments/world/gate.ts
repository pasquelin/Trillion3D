import type { SlotGate } from '../../../session/world/worldModules.ts'
import type { EngineContext } from '../../../session/engine/types.ts'

/**
 * THE INSTRUMENTS MODULE'S WORD ON A WORLD'S IMAGES, one for the world's life, held with its
 * switches and handed by reference to every session it opens (`EngineContext.instrumentsGate`), so
 * each reads it live (`instrumentsRuns`): whether the session's views may draw the debug views over
 * the composed image (`drawn`) — written in place by the module's life alone (`createSlotLife`),
 * drawn before it, as the module is on by default. A switch over the diagnostic mode and the debug
 * settings: drawn, they decide, as they do in a session opened with none, one no world opened. Not
 * drawn, no debug view is drawn over the image whatever they say, the views' row of the pass slots
 * wants no image, so their code is never fetched, and nothing is copied, kept nor marked for them.
 */
export const createInstrumentsGate = (): SlotGate => ({ drawn: true })

/** Whether the instruments module runs for the session of `context`: its world's word
 *  (`instrumentsGate`), read live — on where no world opened the session. The one reading of the
 *  module's word, which the views' row, their code at its head and the read sides that work for
 *  them alone share. Allocation-free. */
export const instrumentsRuns = (context: Pick<EngineContext, 'instrumentsGate'>) =>
  context.instrumentsGate?.drawn !== false
