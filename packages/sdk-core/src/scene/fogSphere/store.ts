import { createNamedStore } from '../namedStore.ts'
import {
  resolveFogSphere,
  sameFogSphere,
  type ResolvedFogSphere,
  type SceneFogSphere,
} from './contracts.ts'

/** The fog spheres of a scene (`createSceneFogSphereStore`). */
export type SceneFogSphereStore = ReturnType<typeof createSceneFogSphereStore>

/** The fog spheres, by name (`createNamedStore`): the frame that plans them reads them again
 *  when `revision` moves. */
export const createSceneFogSphereStore = () =>
  createNamedStore<SceneFogSphere, ResolvedFogSphere>({
    resolve: resolveFogSphere,
    same: sameFogSphere,
    noun: 'fog sphere',
    duplicate: 'DUPLICATE_SCENE_FOG_SPHERE',
    unknown: 'UNKNOWN_SCENE_FOG_SPHERE',
  })
