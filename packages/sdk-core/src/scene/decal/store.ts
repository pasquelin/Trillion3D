import { createNamedStore } from '../namedStore.ts'
import { sameGraphedObject } from '../volume/objectFields.ts'
import { resolveDecal, type ResolvedDecal, type SceneDecal } from './contracts.ts'

/** The decals of a scene (`createSceneDecalStore`). */
export type SceneDecalStore = ReturnType<typeof createSceneDecalStore>

/** The decals of a scene, by name (`createNamedStore`): the frame that projects them reads them
 *  again when `revision` moves. */
export const createSceneDecalStore = () =>
  createNamedStore<SceneDecal, ResolvedDecal>({
    resolve: resolveDecal,
    same: sameGraphedObject,
    noun: 'decal',
    duplicate: 'DUPLICATE_SCENE_DECAL',
    unknown: 'UNKNOWN_SCENE_DECAL',
  })
