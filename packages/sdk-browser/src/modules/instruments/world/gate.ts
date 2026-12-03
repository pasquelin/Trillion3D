import type { SlotGate } from '../../../session/world/worldModules.ts'
import type { EngineContext } from '../../../session/engine/types.ts'
import { slotGateRuns } from '../../../session/moduleGates.ts'

/**
 * THE INSTRUMENTS MODULE'S WORD ON A WORLD'S IMAGES, one for the world's life, held with its
 * switches and handed by reference to every session it opens (`EngineContext.instrumentsGate`), so
 * each reads it live (`debugViewsDrawn`): whether the session's views may draw the debug views over
 * the composed image (`drawn`) — written in place by the module's life alone (`createSlotLife`),
 * drawn before it, as the module is on by default. A switch over the diagnostic mode and the debug
 * settings: drawn, they decide, as they do in a session opened with none, one no world opened. Not
 * drawn, no debug view is drawn over the image whatever they say, the views' row of the pass slots
 * wants no image, so their code is never fetched, and nothing is copied, kept nor marked for them.
 */
export const createInstrumentsGate = (): SlotGate => ({ drawn: true })

/** Whether the session of `rt` may draw the debug views over the image: the instruments module runs,
 *  its world's word (`instrumentsGate`) read live — on where no world opened the session. The one
 *  gate of every reader that works for the views alone: the row (`../wanted.ts`), its code's
 *  encode and submit (`../debugViewsCode.ts`), the surface atlas's redraw and keep for its views,
 *  the scene view's keep of the scene trace, the eye's mark, the sorted pass's copy of the
 *  cursor's pixel (`blend/oit/oitDebug.ts`) and the shadow maps' count of clusters
 *  (`lighting/shadows/pagedShadow/throttleRules.ts`). Off, none of them wants anything, whatever the mode
 *  and the settings say. Here, at the module's light door, so that every one of them reads it
 *  without a ring through the row, which reads two of them. Allocation-free. */
export const debugViewsDrawn = (rt: { readonly context: Pick<EngineContext, 'instrumentsGate'> }) =>
  slotGateRuns(rt.context.instrumentsGate)
