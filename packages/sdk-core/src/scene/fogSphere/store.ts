import { createNamedStore } from '../namedStore.ts'
import {
  resolveFogSphere,
  sameFogSphere,
  type ResolvedFogSphere,
  type SceneFogSphere,
} from './contracts.ts'

/** The fog spheres of a scene (`createSceneLocalFogStore`). */
export type SceneLocalFogStore = ReturnType<typeof createSceneLocalFogStore>

/** The fog spheres, by name (`createNamedStore`): the frame that plans them reads them again
 *  when `revision` moves. */
export const createSceneLocalFogStore = () =>
  createNamedStore<SceneFogSphere, ResolvedFogSphere>({
    resolve: resolveFogSphere,
    same: sameFogSphere,
    noun: 'fog sphere',
    duplicate: 'DUPLICATE_SCENE_FOG_SPHERE',
    unknown: 'UNKNOWN_SCENE_FOG_SPHERE',
  })
