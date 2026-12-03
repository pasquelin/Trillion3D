import type { CubeCaptures } from '../../modules/cubeCaptures/engine.ts'
import type { SceneCaptureHost } from '../../modules/sky/engine.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

/** What draws the scene aside for the captures of a runtime: its engine (`captureHdrViews`). */
export const cubeCaptureHosts = new WeakMap<WebgpuPagesRuntime, SceneCaptureHost>()

/** The cube captures a runtime holds (`encodeCubeCapture.ts`), apart from the code that draws them: the passes that read them import this alone. */
export const heldCubeCaptures = new WeakMap<WebgpuPagesRuntime, CubeCaptures>()

/** Whether any cube capture of the scene is made and read (`ContractKey.captureless`). */
export const cubeCapturesMade = (rt: WebgpuPagesRuntime) =>
  (heldCubeCaptures.get(rt)?.made ?? 0) > 0
