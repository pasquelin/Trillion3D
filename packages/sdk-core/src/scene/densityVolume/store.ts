import { createNamedStore } from '../namedStore.ts'
import { sameGraphedObject } from '../volume/objectFields.ts'
import {
  resolveDensityVolume,
  type ResolvedDensityVolume,
  type SceneDensityVolume,
} from './contracts.ts'

/** The density volumes of a scene (`createSceneDensityVolumeStore`). */
export type SceneDensityVolumeStore = ReturnType<typeof createSceneDensityVolumeStore>

/** The density volumes, by name (`createNamedStore`): the frame that draws them reads them
 *  again when `revision` moves. */
export const createSceneDensityVolumeStore = () =>
  createNamedStore<SceneDensityVolume, ResolvedDensityVolume>({
    resolve: resolveDensityVolume,
    same: sameGraphedObject,
    noun: 'density volume',
    duplicate: 'DUPLICATE_SCENE_DENSITY_VOLUME',
    unknown: 'UNKNOWN_SCENE_DENSITY_VOLUME',
  })
