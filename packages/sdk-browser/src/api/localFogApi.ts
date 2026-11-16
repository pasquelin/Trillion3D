import type {
  ResolvedFogSphere,
  SceneFogSphere,
} from '../../../sdk-core/src/scene/fogSphere/contracts.ts'
import type { SceneLocalFogStore } from '../../../sdk-core/src/scene/fogSphere/store.ts'
import { createNamedStoreApi, type NamedStoreApiInputs } from './namedStoreApi.ts'

/**
 * Public API of the fog spheres (`SceneFogSphere`), the shape of the fog volume objects' API
 * (`fogVolumeApi.ts`) and of the light API: the engine reads the store at the next frame
 * (`refreshFogVolumes`). A fog sphere is seen wherever the scene is — over the scene's own fog,
 * whether the scene has a fog or not.
 */
export function createExplorerLocalFogApi(inputs: NamedStoreApiInputs<SceneLocalFogStore>) {
  const api = createNamedStoreApi<SceneFogSphere, ResolvedFogSphere, SceneLocalFogStore>(
    inputs,
    'fog sphere',
  )
  return {
    /** The fog spheres, in the order they were added; each a detached copy. */
    fogSpheres: api.list,
    /** Adds a volume; a name already held is refused (`DUPLICATE_SCENE_FOG_SPHERE`). */
    addFogSphere: api.add,
    /** Changes a volume: the fields of `patch` replace its own. */
    setFogSphere: api.set,
    /** Removes a volume. */
    removeFogSphere: api.remove,
  }
}
