import { settingsRecord } from '../../../../sdk-core/src/contracts/settingRules.ts'
import {
  SURFACE_CACHE_RULES,
  type SurfaceCacheSettings,
} from '../../../../sdk-core/src/contracts/surfaceCacheOptions.ts'
import { resolveSurfaceCacheSettings } from '../../../../sdk-core/src/lighting/surfaceCache/levelSettings.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { cameraForward } from '../../camera/forward.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { screenProbeSettingsOf } from '../bounce/screen/settingsOf.ts'
import { askRayTracing, rayTracingOf } from '../rays/sceneTrace/runtimeRays.ts'
import { createMaskHold, type MaskHold } from '../rays/sceneTrace/sceneMaskHold.ts'
import { sceneMaskProgramsOf } from '../rays/sceneTrace/sceneMaskPrograms.ts'
import { imageSceneTrace } from '../rays/sceneTrace/sceneTraceImage.ts'
import { sceneTraceWords, type SceneTrace } from '../rays/sceneTrace/sceneTraceResources.ts'
import { sceneTraceFits } from '../surfaceCache/lighting/params.ts'
import { sceneRaysOver } from '../surfaceCache/lighting/surfaceLighting.ts'

/** The scene trace the path tracer made of its own, the hold of the graph masks it cuts by, and the settings it is traced with. */
interface OwnRays {
  sceneTrace?: SceneTrace
  readonly maskHold: MaskHold
  readonly settings: SurfaceCacheSettings
  readonly report: (pass: string) => void
}

const owned = new WeakMap<WebgpuPagesRuntime, OwnRays>()

function ownOf(rt: WebgpuPagesRuntime) {
  let own = owned.get(rt)
  if (!own)
    owned.set(
      rt,
      (own = {
        maskHold: createMaskHold(),
        settings: settingsRecord(SURFACE_CACHE_RULES),
        report: (pass) =>
          rt.diag.engineDiagnostic(
            'scene-mask-hold',
            'A pass failed to compile for the graph masks',
            {
              pass,
            },
          ),
      }),
    )
  return own
}

/**
 * THE SCENE THE PATH TRACER'S RAYS ARE CAST THROUGH in the image: a scene trace of the tracer's own over the scene's acceleration
 * structures and the cut (`imageSceneTrace`), its placements chosen on `encoder` before any ray is cast — as Unreal's path tracer
 * traces the ray tracing scene whatever Lumen does: the same at every image, whether the surface cache lights it or not, has cards or
 * none. None while the scene has no acceleration structures or its file is being read, its buffers do not fit the device, the cut has
 * no tables, or the device's budget refuses the trace.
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
  const words = sceneTraceWords(file, rt.layout.selectionRoots.length, rt.run.gpuSelection)
  if (!sceneTraceFits(device.limits, words)) return undefined
  const own = ownOf(rt)
  resolveSurfaceCacheSettings(rt.context, screenProbeSettingsOf(rt).level, own.settings)
  own.maskHold.settle(sceneMaskProgramsOf(rt.vis.rasters), rt.run.frame, own.report)
  const direction = cameraForward<[number, number, number]>([0, 0, 0], cam.world)
  const eye = { settings: own.settings, eye: cam.eye, direction, treeRoot: cut.treeRoot }
  const { sceneTrace } = imageSceneTrace(own.sceneTrace, rt, device, file, own.maskHold, eye)
  own.sceneTrace = sceneTrace
  if (!sceneTrace) return undefined
  sceneTrace.cullPlacements(encoder, cut.views)
  return sceneRaysOver(sceneTrace, cut.views, own.settings, rt.run.frame, false)
}

/** Gives back the path tracer's own scene trace and its hold: the view is no more path traced. */
export function releasePathTracingRays(rt: WebgpuPagesRuntime) {
  const own = owned.get(rt)
  own?.sceneTrace?.dispose()
  own?.maskHold.dispose()
  owned.delete(rt)
}
