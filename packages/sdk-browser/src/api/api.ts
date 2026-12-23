import { joined } from '../../../sdk-core/src/runtime/joined.ts'
import { DIAGNOSTICS } from '../../../sdk-core/src/diagnostic/views.ts'
import { releaseAll } from '../../../sdk-core/src/runtime/releasable.ts'
import type { ExplorerProbe } from '../session/capabilityProbe.ts'
import type { ExplorerSource } from '../session/prepare.ts'
import type { SessionRuntime } from '../frame/schedule/sessionRuntime.ts'
import { createExplorerCameraApi } from './cameraApi.ts'
import { createExplorerDiagnosticApi } from './diagnosticApi.ts'
import { createExplorerSceneApi } from './sceneApi.ts'
import { createExplorerRenderApi } from './renderApi.ts'
import { createExplorerSelectionApi } from './selectionApi.ts'
import { createExplorerRuleApi } from './ruleApi.ts'
import { createExplorerViewportApi } from './viewportApi.ts'
import { createExplorerTelemetryApi } from './telemetryApi.ts'
import { createExplorerLightApi } from './lightApi.ts'
import { createExplorerPlacedObjectApi } from './placedObjectApi.ts'
import { createExplorerFogVolumeApi } from './fogVolumeApi.ts'
import { createExplorerDecalApi } from './decalApi.ts'
import { createExplorerDensityVolumeApi } from './densityVolumeApi.ts'
import { createExplorerFogSphereApi } from './fogSphereApi.ts'
import { cubeCapturesWanted } from '../modules/cubeCaptures/engine.ts'
import { createExplorerCubeCaptureApi } from './cubeCaptureApi.ts'
import { createExplorerPlanarReflectionApi } from './planarReflectionApi.ts'
import { createExplorerMaterialApi } from './materialApi.ts'

type Inputs = SessionRuntime & {
  capabilities: ExplorerProbe['capabilities']
  preparationMs: number
  moveNamed?: ExplorerSource['moveNamed']
}

/** The engine's own surfaces of the session: its scene changes, its switches, its views, its
 *  lights and materials, its profile. */
function engineApis(inputs: Inputs, onDispose: (release: () => void) => void) {
  const { check, engine, render, flush, capture, scope, canvas, camera, context } = inputs
  const { partitionsJoin } = inputs
  return {
    ...createExplorerSceneApi({
      ...{ check, engine, render, flush, capture, scope, partitionsJoin },
      viewport: inputs.viewport,
    }),
    ...createExplorerRenderApi({ check, engine }),
    ...createExplorerViewportApi({
      ...{ check, engine, camera, canvas },
      ...{ viewport: inputs.viewport, options: inputs.options },
    }),
    ...createExplorerSelectionApi({ check, context }),
    ...createExplorerRuleApi({ check, context, engine }),
    ...createExplorerDiagnosticApi({
      ...{ check, engine, setMode: inputs.setDiagnostic },
      setHlodCell: inputs.setHlodCell,
    }),
    ...createExplorerLightApi({
      ...{ check, engine, moveNamed: inputs.moveNamed },
      store: context.sceneLights,
      imported: context.importedLightIds ?? [],
    }),
    ...createExplorerPlacedObjectApi({ check, engine, context }),
    ...createExplorerFogVolumeApi({ check, engine, store: context.sceneVolumes }),
    ...createExplorerDecalApi({ check, engine, store: context.sceneDecals }),
    ...createExplorerDensityVolumeApi({
      ...{ check, engine },
      store: context.sceneDensityVolumes,
    }),
    ...createExplorerFogSphereApi({ check, engine, store: context.sceneFogSphere }),
    ...createExplorerCubeCaptureApi({
      check,
      engine,
      store: context.sceneCubeCapture,
      wanted: () => cubeCapturesWanted(context),
    }),
    ...createExplorerPlanarReflectionApi({
      check,
      engine,
      store: context.scenePlanarReflection,
    }),
    ...createExplorerMaterialApi({
      ...{ check, engine, onDispose },
      draws: context.draws,
    }),
    ...createExplorerTelemetryApi(inputs.profiler, engine),
  }
}

export function createExplorerApi(inputs: Inputs) {
  const { options, camera, center, canvas, state } = inputs
  const materialReleases: (() => void)[] = []
  return joined({
    ...{ capabilities: inputs.capabilities, preparationMs: inputs.preparationMs },
    ...{ camera, center, bounds: inputs.bounds, metadata: inputs.metadata, canvas },
    /** The session's one engine, the WebGPU page raster. */
    engine: inputs.engine,
    render: inputs.render,
    /** The frame a session that does not draw lives in `render`'s place (`drawing`): its streaming
     *  and the programs its next image binds; no image, no view, no image's work submitted. Its
     *  leader runs its own prologue first, and no epilogue: no frame was drawn. */
    live: inputs.live,
    /** Whether the session's frames draw their image (`MeasuredWorldOptions.drawing`); written by
     *  `setDrawing`, from the next frame. */
    get drawing() {
      return state.drawing
    },
    setDrawing: inputs.setDrawing,
    /** What the next frame waits for: the families it draws with still on their way, a wait for
     *  pages drawing its images (`../session/familyUse.ts`). */
    frameWaits: inputs.frameWaits,
    /** @internal What is on its way to its images, in words: what a world that has drawn no frame
     *  is said to wait for (`../session/openWatch.ts`). */
    onItsWay: inputs.onItsWay,
    capture: inputs.capture,
    /** The composed image at a size of its own, drawn offscreen, bottom row first. */
    captureView: inputs.captureView,
    /** The WebGPU device the session draws on: a world reopening keeps it. */
    gpuDevice: inputs.gpuDevice,
    dispose() {
      releaseAll(materialReleases)
      inputs.dispose()
    },
    ...{ setPose: inputs.setPose, awaitPages: inputs.awaitPages, flush: inputs.flush },
    ...engineApis(inputs, (release) => materialReleases.push(release)),
    ...createExplorerCameraApi({ options, camera, center }),
    get diagnostic() {
      return state.diagnostic
    },
    diagnostics: DIAGNOSTICS,
  })
}
