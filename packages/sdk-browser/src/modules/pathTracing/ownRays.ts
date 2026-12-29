import { settingsRecord } from '../../../../sdk-core/src/contracts/settingRules.ts'
import {
  SURFACE_ATLAS_RULES,
  type SurfaceAtlasSettings,
} from '../../../../sdk-core/src/contracts/surfaceAtlasOptions.ts'
import { resolveSurfaceAtlasSettings } from '../../../../sdk-core/src/lighting/surfaceAtlas/levelSettings.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { cameraForward } from '../../camera/forward.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { viewProbeSettingsOf } from '../../lighting/bounce/screen/settingsOf.ts'
import { askRayTracing, rayTracingOf } from '../../lighting/rays/sceneTrace/runtimeRays.ts'
import { createMaskHold, type MaskHold } from '../../lighting/rays/sceneTrace/sceneMaskHold.ts'
import { sceneMaskProgramsOf } from '../../lighting/rays/sceneTrace/sceneMaskPrograms.ts'
import {
  cullTracedPlacements,
  imageSceneTrace,
  maskHoldReport,
} from '../../lighting/rays/sceneTrace/sceneTraceImage.ts'
import type { SceneTrace } from '../../lighting/rays/sceneTrace/sceneTraceResources.ts'
import { sceneRaysOver } from '../../lighting/surfaceAtlas/lighting/surfaceLighting.ts'

/** The scene trace the path tracer made of its own, the hold of the graph masks it cuts by, and the settings it is traced with. */
interface OwnRays {
  sceneTrace?: SceneTrace
  readonly maskHold: MaskHold
  readonly settings: SurfaceAtlasSettings
  readonly report: (pass: string) => void
  /** Why the device refused the trace, as last said: a refusal is said once, again only once a trace was made since. */
  said?: string
  /** The last image a view that stands still drew (`followOwnWaves`). */
  stillAt?: number
}

const owned = new WeakMap<WebgpuPagesRuntime, OwnRays>()

function ownOf(rt: WebgpuPagesRuntime) {
  let own = owned.get(rt)
  if (!own)
    owned.set(
      rt,
      (own = {
        maskHold: createMaskHold(),
        settings: settingsRecord(SURFACE_ATLAS_RULES),
        report: maskHoldReport(rt),
      }),
    )
  return own
}

/**
 * THE SCENE THE PATH TRACER'S RAYS ARE CAST THROUGH in the image: a scene trace of the tracer's own over the scene's acceleration
 * structures and the cut (`imageSceneTrace`), its placements chosen on `encoder` before any ray is cast — the scene traced whatever
 * the surface atlas's lighting does: the same at every image, whether the surface atlas lights it or not, has imprints or
 * none. None while the scene has no acceleration structures or its file is being read, the cut has no tables, or the device refuses
 * the trace (its budget, or a buffer too large to bind: `ensureSceneTrace`).
 */
export function pathTracingRays(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
) {
  askRayTracing(rt)
  const file = rayTracingOf(rt),
    cut = rt.run.gpuSelection?.cutTables()
  if (!file || !cut) return undefined
  const own = ownOf(rt)
  resolveSurfaceAtlasSettings(rt.context, viewProbeSettingsOf(rt).level, own.settings)
  own.maskHold.settle(
    sceneMaskProgramsOf(rt.vis.rasters, rt.vis.drawsCopies),
    rt.run.frame,
    own.report,
    rt.run.gate,
  )
  const direction = cameraForward<[number, number, number]>([0, 0, 0], cam.world)
  const eye = { settings: own.settings, eye: cam.eye, direction, treeRoot: cut.treeRoot }
  const { sceneTrace, why } = imageSceneTrace(
    own.sceneTrace,
    rt,
    device,
    file,
    own.maskHold,
    eye,
    rt.run.frame - (own.stillAt ?? -Infinity) <= WAVES_HELD,
  )
  own.sceneTrace = sceneTrace
  noteTraceRefusal(rt, why)
  if (!sceneTrace) return undefined
  cullTracedPlacements(rt, encoder, sceneTrace, cut.views)
  return sceneRaysOver(sceneTrace, cut.views, own.settings, rt.run.frame, false)
}

/** The images the waves stand still for after a view that stood still drew: more than the views of a session take turns by. */
const WAVES_HELD = 4

/** Holds the waves the tracer's next images meet where the view just drawn stands still (`still`: nothing but the waves changed since its last image),
 *  whatever its other views do: they stand still while samples add up, as the clouds do, for a wave that moved would start the run over at each
 *  image. While every view moves, they go on. */
export function followOwnWaves(rt: WebgpuPagesRuntime, still: boolean) {
  if (still) ownOf(rt).stillAt = rt.run.frame
}

/** @internal Why the device refused the tracer's own trace at this image (`why`), none where it made one: said once, again only once a
 *  trace was made since, and kept while it holds (`pathTracingRefused`). */
export function noteTraceRefusal(rt: WebgpuPagesRuntime, why: string | undefined) {
  const own = ownOf(rt)
  if (why !== own.said && why)
    rt.diag.engineDiagnostic('path-tracing-refused', 'The path tracer’s scene trace is refused', {
      why,
    })
  own.said = why
}

/** Whether the device refused the tracer's own trace at the last image that asked it (`noteTraceRefusal`): a refusal changes
 *  nothing a view shows — lit as without the tracer — and nothing wakes for it; the next image drawn for anything else asks again. */
export const pathTracingRefused = (rt: WebgpuPagesRuntime) => owned.get(rt)?.said !== undefined

/** Gives back the path tracer's own scene trace, retired with the image that may still name it
 *  (it retires its own), and its hold: the view is no more path traced. Whether the session held
 *  them. */
export function releasePathTracingRays(rt: WebgpuPagesRuntime) {
  const own = owned.get(rt)
  if (!own) return false
  owned.delete(rt)
  // The trace retires its own textures and buffers with the bytes they hold (`HeldSet.dispose`,
  // `ensureSet`); the hold names programs alone, no GPU memory.
  own.sceneTrace?.dispose()
  own.maskHold.dispose()
  return true
}
