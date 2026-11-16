/**
 * The translucency lighting volume's door to the renderer: what a frame reads of the volume's own
 * passes while their code may be absent — their row of the pass slots
 * (`TRANSLUCENCY_VOLUME_SLOT`), the cells the surfaces mark as the renderer's light step prepares
 * them (`translucencyVolumeMarks`, lent by their code as it loads), the stages compiled ahead for
 * the blended layers about to join (`translucencyVolumeAhead`) — and the types of what a view holds
 * of it. Their code — the volume's GPU work, its passes, resources and programs, its injection and
 * filters, the cascades' placement, its spheres' debug view, and what they give back — is the
 * `translucencyVolume` family's (`./translucencyVolumeCode.ts`), fetched by the first image of a
 * session whose blended surfaces are lit from it. The read side the blends, the debug views and the
 * other passes bind whatever the volume does is no part of it (`lighting/translucency/`). Tests read
 * the rest through the kit (`./kit.fixture.ts`).
 */
import { readSetting } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { TRANSLUCENCY_VOLUME_RULES } from '../../../../sdk-core/src/contracts/translucencyVolumeOptions.ts'
import type { PassSlot } from '../../frame/slots/passSlot.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { translucencyVolumeRuns } from './world/gate.ts'

export type { PublishedVolume, TranslucencyVolumeGpu } from './gpu.ts'
export type { Cascade } from './bounds.ts'
export { translucencyVolumeMarks } from './marksLent.ts'
export { translucencyVolumeAhead } from './ahead.ts'

/** Whether the session of `rt` may draw the volume's own passes: the translucency volume module
 *  runs (`translucencyVolumeRuns`, the world's word read live — on where no world opened the
 *  session), its blend programs read the volume (`vis.blendPipelines.translucencyVolume`, a scene's
 *  surface lit from it) and the settings make it (`translucencyVolume`). Read from the module's word,
 *  the scene's programs and the settings alone, allocation-free: a SUPERSET of what the code draws,
 *  writes or asks — the volume, its marks and its spheres are made only while a drawn surface reads
 *  it in a lit image, none of them while the module is off. */
const translucencyVolumeWanted = (rt: WebgpuPagesRuntime) =>
  translucencyVolumeRuns(rt.context) &&
  !!rt.vis.blendPipelines?.translucencyVolume &&
  readSetting(TRANSLUCENCY_VOLUME_RULES, rt.context, 'translucencyVolume')

/** The volume's row of the pass slots: the volume built once the surfaces are lit, before the
 *  subsurface scattering (`beforeSky`, first by the table's order), the spheres of its debug view
 *  over the transparents and the heterogeneous volumes (`overTransparents`, after the volumes'),
 *  wanted where the module runs and the session may draw them (`translucencyVolumeWanted`). No lit
 *  resource, switch nor metric: while the code is absent the image is the one drawn while the
 *  volume's passes compile — no volume made, the blends binding the one-cell stand-in and reading
 *  black. */
export const TRANSLUCENCY_VOLUME_SLOT: PassSlot = {
  family: 'translucencyVolume',
  points: ['beforeSky', 'overTransparents'],
  wanted: translucencyVolumeWanted,
}
