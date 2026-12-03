/**
 * The translucent light volume's door to the renderer: what a frame reads of the volume's own
 * passes while their code may be absent — their row of the pass slots
 * (`TRANSLUCENT_LIGHT_VOLUME_SLOT`), the cells the surfaces mark as the renderer's light step prepares
 * them (`translucentLightVolumeMarks`, lent by their code as it loads), the stages compiled ahead for
 * the blended layers about to join (`translucentLightVolumeAhead`) — and the types of what a view holds
 * of it. Their code — the volume's GPU work, its passes, resources and programs, its injection and
 * filters, the cascades' placement, its spheres' debug view, and what they give back — is the
 * `translucentLightVolume` family's (`./translucentLightVolumeCode.ts`), fetched by the first image of a
 * session whose blended surfaces are lit from it. The read side the blends, the debug views and the
 * other passes bind whatever the volume does is no part of it (`lighting/translucency/`). Tests read
 * the rest through the kit (`./kit.fixture.ts`).
 */
import type { PassSlot } from '../../frame/slots/passSlot.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { translucentLightVolumeOn } from './world/gate.ts'

export type { PublishedVolume, TranslucentLightVolumeGpu } from './gpu.ts'
export type { Cascade } from './bounds.ts'
export { translucentLightVolumeMarks } from './marksLent.ts'
export { translucentLightVolumeAhead } from './ahead.ts'

/** Whether the session of `rt` may draw the volume's own passes: the translucent light volume module
 *  runs and the settings make it (`translucentLightVolumeOn`, the world's word read live — on where no
 *  world opened the session), and its blend programs read the volume
 *  (`vis.blendPipelines.translucentLightVolume`, a scene's surface lit from it). Read from the module's word,
 *  the scene's programs and the settings alone, allocation-free: a SUPERSET of what the code draws,
 *  writes or asks — the volume, its marks and its spheres are made only while a drawn surface reads
 *  it in a lit image, none of them while the module is off. */
const translucentLightVolumeWanted = (rt: WebgpuPagesRuntime) =>
  !!rt.vis.blendPipelines?.translucentLightVolume && translucentLightVolumeOn(rt.context)

/** The volume's row of the pass slots: the volume built once the surfaces are lit, before the
 *  subsurface scattering (`beforeSky`, first by the table's order), the spheres of its debug view
 *  over the transparents and the density volumes (`overTransparents`, after the volumes'),
 *  wanted where the module runs and the session may draw them (`translucentLightVolumeWanted`). No lit
 *  resource, switch nor metric: while the code is absent the image is the one drawn while the
 *  volume's passes compile — no volume made, the blends binding the one-cell stand-in and reading
 *  black. */
export const TRANSLUCENT_LIGHT_VOLUME_SLOT: PassSlot = {
  family: 'translucentLightVolume',
  points: ['beforeSky', 'overTransparents'],
  wanted: translucentLightVolumeWanted,
}
