import {
  createMarkStore,
  type MarkStore,
} from '../../../../../sdk-core/src/modules/marks/ring/markStore.ts'

/**
 * THE TYRE MARKS MODULE'S WORD ON A WORLD'S MARKS, one for the world's life, held with its switches
 * and handed by reference to every session it opens (`EngineContext.marksGate`), so each reads it
 * live: the world's marks themselves (`MarkStore`), whose `drawn` the module's life alone writes
 * (`createSlotLife`), drawn before it. Turned off, every mark laid is let go at once
 * (`createMarkStore`); not drawn, the vehicles lay no node (`layVehicleMarks`), the marks' row of
 * the pass slots wants no image and their code is never fetched (`../wanted.ts`).
 */
export const createMarksGate = (): MarkStore => createMarkStore()
