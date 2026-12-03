import type { RayTracing } from '../../../../../sdk-core/src/lighting/rayTracingFile.ts'
import type { SurfaceAtlasSettings } from '../../../../../sdk-core/src/contracts/surfaceAtlasOptions.ts'
import {
  readCutSetting,
  viewDistanceFactor,
} from '../../../../../sdk-core/src/contracts/cutOptions.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { cacheRootsOf } from '../../surfaceAtlas/placements.ts'
import { traceViewOf } from '../../surfaceAtlas/lighting/params.ts'
import type { MaskHold } from './sceneMaskHold.ts'
import { sceneMaskNone } from './sceneMaskNone.ts'
import { NO_SCENE_CUTOUTS, sceneMaskOf, wornActors } from './sceneMaskWords.ts'
import { ensureSceneTrace, type SceneTrace } from './sceneTraceResources.ts'
import { sceneCopiesOf } from './sceneCopies.ts'

/** Where an image's rays leave from and look: the settings of their trace, the eye, the view's direction and the cut's root. */
export interface SceneTraceEye {
  readonly settings: SurfaceAtlasSettings
  readonly eye: ArrayLike<number>
  readonly direction: readonly [number, number, number]
  readonly treeRoot: number
}

/** What says, on `rt`'s diagnostics, a pass whose kernels failed to compile for the graph masks a hold settled on (`MaskHold.settle`). */
export const maskHoldReport = (rt: WebgpuPagesRuntime) => (pass: string) =>
  rt.diag.engineDiagnostic('scene-mask-hold', 'A pass failed to compile for the graph masks', {
    pass,
  })

/**
 * THE SCENE TRACE `held` BROUGHT UP TO AN IMAGE: made once for its size and file (`ensureSceneTrace`; `why` says what the device's
 * budget refused), its any-hit test reading the atlas, the surfaces' records and the graph frame the rasters read and cutting by the
 * graph masks `maskHold` holds — until the atlas and the sampler are named, the stand-ins, and no placement marked masked —, its table
 * of placements brought level with the cut's roots — their copy words with them once this session draws copies of models' instances
 * (`WebgpuVisState.drawsCopies`, `sceneCopies.ts`): a session that draws none holds none, whatever another holds — and its parameters written for the image's `eye`. What the surface atlas's lighting
 * casts its rays through, and the path tracer through one of its own (`../../../modules/pathTracing/ownRays.ts`).
 */
export function imageSceneTrace(
  held: SceneTrace | undefined,
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  file: RayTracing,
  maskHold: MaskHold,
  eye: SceneTraceEye,
) {
  const selection = rt.run.gpuSelection
  const made = ensureSceneTrace(
    held,
    device,
    file,
    rt.layout.selectionRoots.length,
    selection,
    maskHold,
    rt.vis.drawsCopies,
  )
  const { sceneTrace } = made
  if (!sceneTrace) return made
  const { textures, mapsSampler } = rt.vis
  const reads = sceneTrace.maskReads
  if (textures && mapsSampler) {
    const table = rt.vis.materialTable.viewFor(device),
      frame = rt.vis.graphFrame.bufferOn(device)
    if (
      reads.color !== textures.color ||
      reads.sampler !== mapsSampler ||
      reads.table !== table ||
      reads.frame !== frame
    )
      sceneTrace.maskReads = { color: textures.color, sampler: mapsSampler, table, frame }
  } else if (reads !== sceneMaskNone(device)) sceneTrace.maskReads = sceneMaskNone(device)
  sceneTrace.syncPlacements(
    rt.layout.selectionRoots,
    selection,
    cacheRootsOf(rt),
    textures && mapsSampler ? sceneMaskOf(rt) : NO_SCENE_CUTOUTS,
    wornActors(rt.context.worldRoots?.surfaces, file.actorRanks),
    sceneCopiesOf(rt),
    rt.layout.ranksEpoch,
  )
  sceneTrace.writeParams(
    traceViewOf(eye.settings, eye.eye, eye.direction, eye.treeRoot, {
      scale: viewDistanceFactor(rt),
      culled: readCutSetting(rt, 'cutDrawDistanceCulling'),
    }),
  )
  return made
}
