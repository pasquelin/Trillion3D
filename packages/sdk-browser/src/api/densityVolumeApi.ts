import type {
  ResolvedDensityVolume,
  SceneDensityVolume,
} from '../../../sdk-core/src/scene/densityVolume/contracts.ts'
import type { SceneDensityVolumeStore } from '../../../sdk-core/src/scene/densityVolume/store.ts'
import { createNamedStoreApi, type NamedStoreApiInputs } from './namedStoreApi.ts'

/**
 * Public API of the density volumes (`SceneDensityVolume`), the shape of the fog volume
 * API (`fogVolumeApi.ts`): the engine reads the store at the next frame. A volume reads the sparse
 * texture the compiler wrote for the node `source` of the scene.
 */
export function createExplorerDensityVolumeApi(
  inputs: NamedStoreApiInputs<SceneDensityVolumeStore>,
) {
  const api = createNamedStoreApi<
    SceneDensityVolume,
    ResolvedDensityVolume,
    SceneDensityVolumeStore
  >(inputs, 'density volume')
  return {
    /** The density volumes, in the order they were added; each a detached copy. */
    densityVolumes: api.list,
    /** Adds a volume; a name already held is refused (`DUPLICATE_SCENE_DENSITY_VOLUME`). */
    addDensityVolume: api.add,
    /** Changes a volume: the fields of `patch` replace its own. */
    setDensityVolume: api.set,
    /** Removes a volume. */
    removeDensityVolume: api.remove,
  }
}
