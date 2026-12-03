import type { ResolvedDecal, SceneDecal } from '../../../sdk-core/src/scene/decal/contracts.ts'
import type { SceneDecalStore } from '../../../sdk-core/src/scene/decal/store.ts'
import { createNamedStoreApi, type NamedStoreApiInputs } from './namedStoreApi.ts'

/**
 * Public API of the decals (`SceneDecal`), the shape of the fog volumes' (`fogVolumeApi.ts`): the
 * engine reads the store at the next frame and projects each decal's box onto the opaque surfaces
 * it holds (`../modules/decals/decalFrame.ts`). A mesh that wears a decal material is one, which
 * the world writes here (`../session/world/decals.ts`).
 */
export function createExplorerDecalApi(inputs: NamedStoreApiInputs<SceneDecalStore>) {
  const api = createNamedStoreApi<SceneDecal, ResolvedDecal, SceneDecalStore>(inputs, 'decal')
  return {
    /** The decals, in the order they were added; each a detached copy. */
    decals: api.list,
    /** Adds a decal; a name already held is refused (`DUPLICATE_SCENE_DECAL`). */
    addDecal: api.add,
    /** Changes a decal: the fields of `patch` replace its own. */
    setDecal: api.set,
    /** Removes a decal. */
    removeDecal: api.remove,
  }
}
