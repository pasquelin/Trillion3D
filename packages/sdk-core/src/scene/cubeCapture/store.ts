import { createNamedStore } from '../namedStore.ts'
import {
  resolveCubeCapture,
  sameCubeCapture,
  type ResolvedCubeCapture,
  type SceneCubeCapture,
} from './contracts.ts'

/** The cube captures of a scene (`createSceneCubeCaptureStore`). */
export type SceneCubeCaptureStore = ReturnType<typeof createSceneCubeCaptureStore>

/**
 * The cube captures, by name (`createNamedStore`): the frame that captures them reads them again when `revision` moves. Beside the
 * store's own members, `recapture()` asks every capture to be drawn again, and `recaptures` counts the asks, for the frame to see.
 */
export function createSceneCubeCaptureStore() {
  const named = createNamedStore<SceneCubeCapture, ResolvedCubeCapture>({
    resolve: resolveCubeCapture,
    same: sameCubeCapture,
    noun: 'cube capture',
    duplicate: 'DUPLICATE_SCENE_CUBE_CAPTURE',
    unknown: 'UNKNOWN_SCENE_CUBE_CAPTURE',
  })
  let recaptures = 0
  return Object.defineProperties(Object.create(named) as typeof named, {
    recapture: { value: () => void recaptures++ },
    recaptures: { get: () => recaptures },
  }) as typeof named & { recapture(): void; readonly recaptures: number }
}
