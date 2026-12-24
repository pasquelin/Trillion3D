import { createDeferred } from '../../runtime/deferred.ts'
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
 * store's own members, `recapture()` asks every capture to be drawn again, its promise kept once `recaptured()` says an image was drawn with
 * them all, and `recaptures` counts the asks, for the frame to see.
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
  let asked: ReturnType<typeof createDeferred<void>> | undefined
  return Object.defineProperties(Object.create(named) as typeof named, {
    recapture: {
      value() {
        recaptures++
        return (asked ??= createDeferred<void>()).promise
      },
    },
    recaptured: {
      value() {
        asked?.resolve()
        asked = undefined
      },
    },
    recaptures: { get: () => recaptures },
  }) as typeof named & {
    recapture(): Promise<void>
    recaptured(): void
    readonly recaptures: number
  }
}
