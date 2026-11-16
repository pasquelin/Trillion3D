/**
 * The fog's door to the renderer: what a frame reads of the volumetric fog's and the local fog
 * volumes' own passes while their code may be absent — their row of the pass slots
 * (`FOG_PASS_SLOT`) and the volume as the renderer's encode of the fog builds it (`fogVolumePass`,
 * lent by their code as it loads) — and the types of what a frame holds of them. Their code — the volume, its lights,
 * static and traced terms, voxelisation and sun light function, the local volumes' plan, lists and
 * sky term, and what they give back — is the `fog` family's (`./fogCode.ts`), fetched by the first
 * image of a session that may draw them. The read side the lighting, the transparents, the sky, the
 * water and the other modules bind whatever the fog does is no part of it (`lighting/fog/`,
 * `frame/render/encodeFogVolume.ts`, `localFogGpu.ts`). Tests read the rest through the kit
 * (`./kit.fixture.ts`).
 */
import type { PassSlot } from '../../frame/slots/passSlot.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { fogSettingsOf, sceneBuildsFogVolume } from '../../frame/render/fogSettings.ts'
import { fogRuns } from './world/gate.ts'

export type { FogVolumeGpu } from './gpu.ts'
export type { FogStaticLight } from './staticLight.ts'
export type { FogAtlas } from './voxelGraph.ts'
export type { VoxelGraphMaps } from './voxelGpu.ts'
export { fogVolumePass } from './volumeLent.ts'

/** Whether the session of `rt` may draw the fog's own passes: the fog module runs (`fogRuns`, the
 *  world's word read live — on where no world opened the session), and its scene's height fog
 *  builds a volume under the run's settings (`sceneBuildsFogVolume`) or its scene holds a local fog
 *  volume, its project draws them (`localFogVolumeSupport`, `WebgpuPagesSetup.localFog`) and the
 *  run's settings do (`localFogVolumes`: off, the code publishes none, `prepareLocalFog`). Read
 *  from the module's word, the scene and the settings alone, allocation-free: a SUPERSET of what the
 *  code draws, writes or asks — the sun's function and the volume are built of the volume the scene
 *  turns on in a view that shows it, the local volumes' passes of the store's volumes, none of them
 *  while the module is off. */
const fogWanted = (rt: WebgpuPagesRuntime) =>
  fogRuns(rt.context) &&
  (sceneBuildsFogVolume(rt) ||
    ((rt.context.sceneLocalFog?.count ?? 0) > 0 &&
      rt.setup.localFog &&
      fogSettingsOf(rt).localFogVolumes))

/** The fog's row of the pass slots: the local fog volumes published once the lights are pushed
 *  (`lightsPushed`), their lists culled once the depth pyramid is built (`depthPyramidBuilt`), the
 *  sky light's term in them once its read uniform is written (`skyLightWritten`), the sun's light
 *  function for the volume before the volume is built, after the sampled lighting's passes there
 *  (`beforeFog`, by the table's order); wanted where the module runs and the session may draw them
 *  (`fogWanted`). A
 *  quiet view is drawn again while the sun's function waits (`fogSunLightFunction`, the code's
 *  `drawsAgain`). No lit resource, switch nor metric: while the code is absent the image is the one
 *  drawn while the volume's passes compile — the analytic fog alone, the local volumes drawn by none,
 *  the programs bound to the stand-ins. */
export const FOG_PASS_SLOT: PassSlot = {
  family: 'fog',
  points: ['lightsPushed', 'depthPyramidBuilt', 'skyLightWritten', 'beforeFog'],
  wanted: fogWanted,
  term: 'fogSunLightFunction',
}
