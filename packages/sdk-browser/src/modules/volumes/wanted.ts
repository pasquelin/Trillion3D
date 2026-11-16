// Whether a session draws the density volumes, read while their code may be absent: by their
// row of the pass slots (`VOLUMES_SLOT.wanted`, `./engine.ts`), by their code itself, and by what
// reads them beside their passes — the lit passes' read of their shadows (`volumeShadowsOn`), the
// translucent light volume they take their indirect light from. From the module's word, the session's
// store and the settings alone, so a frame that draws none fetches no byte of them.
import { readDensityVolumeSetting } from '../../../../sdk-core/src/contracts/densityVolumeOptions.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'

/** What a session's context says of its volumes: the store its page declares them in, and its
 *  world's word on the module (`EngineContext.volumesGate`), none for a session no world opened. */
type VolumesContext = Pick<
  WebgpuPagesRuntime['context'],
  'sceneDensityVolumes' | 'volumesGate'
>

/** Whether the volumes module lets the session draw its volumes: its world's word, read live
 *  (`SlotGate.drawn`); a session no world opened draws them. */
const volumesModuleDraws = (context: VolumesContext) => context.volumesGate?.drawn !== false

/** Whether the session's store holds a volume its module lets it draw. */
export const drawsVolumes = (context: VolumesContext) =>
  !!context.sceneDensityVolumes?.count && volumesModuleDraws(context)

/** Whether the session draws its volumes as the module and the settings say: a volume its module
 *  lets it draw (`drawsVolumes`), the volumes switched on and allowed by the settings
 *  (`densityVolumes`, `densityVolumesAllowed`). The one test of the row
 *  (`volumesWanted`, which the lit passes' read of their shadows asks too, `volumeShadowsOn`) and of
 *  the code (`liveShadingContext.ts`, `drawnVolumes`). */
export const volumesDrawn = (rt: WebgpuPagesRuntime) =>
  drawsVolumes(rt.context) &&
  !!readDensityVolumeSetting(rt, 'densityVolumes') &&
  !!readDensityVolumeSetting(rt, 'densityVolumesAllowed')

/** Whether the volumes are laid under the transparents. Composited with the translucency
 *  (`Translucency` on), the volumes go before the transparents, which are then drawn over them, and
 *  the march writes the camera's beer map they read; or after them as `Composition` says; else
 * after (`GetDensityVolumesComposition`). */
export const volumesUnderTransparents = (rt: WebgpuPagesRuntime) =>
  !!readDensityVolumeSetting(rt, 'densityVolumesTranslucency') &&
  readDensityVolumeSetting(rt, 'densityVolumesComposition') === 0

/**
 * Whether an image would draw the volumes with their code (`VOLUMES_SLOT.wanted`): the session
 * draws them (`volumesDrawn`) and holds a sparse volumes file to read them from
 * (`EngineContext.sparseVolumesFile`). A SUPERSET of what the code draws or
 * writes: at each of its points, the code makes no state, reads no file, encodes no pass and
 * publishes none of the camera's beer map, the shadows' buffer or the clocks a later pass reads,
 * where one of these is missing (`liveShadingContext.ts`, `heldStateOf`) — the visibility of each
 * volume, its graph and the file's arrival are the code's to read.
 */
export const volumesWanted = (rt: WebgpuPagesRuntime) =>
  !!rt.context.sparseVolumesFile && volumesDrawn(rt)
