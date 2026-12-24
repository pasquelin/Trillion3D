import type {
  ResolvedCubeCapture,
  SceneCubeCapture,
} from '../../../sdk-core/src/scene/cubeCapture/contracts.ts'
import type { SceneCubeCaptureStore } from '../../../sdk-core/src/scene/cubeCapture/store.ts'
import { createNamedStoreApi, requiredStore, type NamedStoreApiInputs } from './namedStoreApi.ts'

/**
 * Public API of the cube captures (`SceneCubeCapture`), the shape of the fog spheres' API
 * (`fogSphereApi.ts`): the engine reads the store at the next frame and captures again the ones that changed.
 */
export function createExplorerCubeCaptureApi(
  inputs: NamedStoreApiInputs<SceneCubeCaptureStore> & {
    /** Whether the session may make the captures of its scene (`cubeCapturesWanted`). */
    wanted: () => boolean
    /** Runs what it is given at the session's close. */
    onDispose?: (release: () => void) => void
  },
) {
  const api = createNamedStoreApi<SceneCubeCapture, ResolvedCubeCapture, SceneCubeCaptureStore>(
    inputs,
    'cube capture',
  )
  // Whoever waits for the captures asked again waits no more, their code arrived or not.
  inputs.onDispose?.(() => inputs.store?.recaptured())
  return {
    /** The cube captures, in the order they were added; each a detached copy. */
    cubeCaptures: api.list,
    /** Adds a capture; a name already held is refused (`DUPLICATE_SCENE_CUBE_CAPTURE`). */
    addCubeCapture: api.add,
    /** Changes a capture: the fields of `patch` replace its own. */
    setCubeCaptureObject: api.set,
    /** Removes a capture. */
    removeCubeCapture: api.remove,
    /** Asks every capture to be drawn again at the next images: after the scene changed. Where the
     *  session makes some, the ask draws the main view once (`recaptureReflections`), whose look reads
     *  it and starts the captures: a still view is captured again, its reflection then drawn once
     *  with the new cubes.
     *  @returns Kept once an image was drawn with every capture made again — one the device refused
     *  left with the image it had —, or once none will be: the session closed, no capture left, their
     *  code's load refused; at once where it makes none. */
    recaptureCubeCaptures(): Promise<void> {
      inputs.check()
      const store = requiredStore(inputs.store, 'cube capture')
      const shown = store.recapture()
      if (inputs.wanted()) inputs.engine.recaptureReflections()
      else store.recaptured()
      return shown
    },
  }
}
