import { readSetting } from '../../../../../sdk-core/src/contracts/settingRules.ts'
import { TRANSLUCENCY_VOLUME_RULES } from '../../../../../sdk-core/src/contracts/translucencyVolumeOptions.ts'
import type { SlotGate } from '../../../session/world/worldModules.ts'
import type { EngineContext } from '../../../session/engine/types.ts'
import { slotGateRuns } from '../../../session/moduleGates.ts'

/**
 * THE TRANSLUCENCY VOLUME MODULE'S WORD ON A WORLD'S IMAGES, one for the world's life, held with its
 * switches and handed by reference to every session it opens (`EngineContext.translucencyVolumeGate`),
 * so each reads it live (`translucencyVolumeRuns`): whether the session's views may make the
 * translucency lighting volume (`drawn`) — written in place by the module's life alone
 * (`createSlotLife`), drawn before it, as the module is on by default. A switch over the volume's
 * setting `translucencyVolume`: drawn, it decides, as it does in a session opened with none, one no
 * world opened. Not drawn, no volume is made whatever it says — the blends lit from the volume bind
 * the one-cell stand-in and read black, the sampled lighting samples nothing for it —, the volume's
 * row of the pass slots wants no image and no joining layer fetches its code.
 */
export const createTranslucencyVolumeGate = (): SlotGate => ({ drawn: true })

/** Whether the translucency volume module runs for the session of `context`: its world's word
 *  (`translucencyVolumeGate`), read live — on where no world opened the session. The one reading of
 *  the module's word, which its code reads, and the volume's row of the pass slots, the fetch for
 *  the layers that join and the sampled lighting's samples for the volume with the setting it
 *  switches (`translucencyVolumeOn`). Allocation-free. */
export const translucencyVolumeRuns = (context: Pick<EngineContext, 'translucencyVolumeGate'>) =>
  slotGateRuns(context.translucencyVolumeGate)

/** Whether the session of `context` makes the translucency volume: its module runs
 *  (`translucencyVolumeRuns`) and the settings make it (`translucencyVolume`). The one reading of
 *  the module's word with the setting it switches, which the volume's row, the fetch for the layers
 *  that join and the sampled lighting's samples for the volume share. Allocation-free. */
export const translucencyVolumeOn = (context: EngineContext) =>
  translucencyVolumeRuns(context) &&
  readSetting(TRANSLUCENCY_VOLUME_RULES, context, 'translucencyVolume')
