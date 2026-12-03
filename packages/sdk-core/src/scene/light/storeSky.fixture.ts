// What a write of the light store moves of a capture of the sky (`skyInputsEpoch`) and of the view.
import { validateSceneAtmosphere } from '../core/atmosphere.ts'
import type { SceneEnvironment } from '../core/environment.ts'
import type { SceneLight } from './contracts.ts'
import { createSceneLightStore, type SceneLightStore } from './store.ts'

/** A lamp of the scene, its id `id`. */
export const lamp = (id: string): SceneLight => ({
  id,
  kind: 'point',
  position: [1, 2, 3],
  color: [1, 0.5, 0.25],
  intensity: 4,
  range: 10,
  castsShadow: false,
})

/** The sun: a directional light, the air's first light where there is air. */
export const SUN: SceneLight = {
  id: 'sun',
  kind: 'directional',
  direction: [0, -1, 0],
  color: [1, 1, 1],
  intensity: 1,
  castsShadow: false,
}

/** What a write moved: the sky's key, a capture of the sky asked for each step, and the epoch every
 *  view follows, the view drawn for each step. */
export function moved(store: SceneLightStore, write: () => unknown) {
  const sky = store.skyInputsEpoch,
    epoch = store.epoch
  write()
  return { sky: store.skyInputsEpoch - sky, epoch: store.epoch - epoch }
}

/** A capture of the sky asked once, the view drawn once. */
export const ASKED = { sky: 1, epoch: 1 }
/** The view drawn once, no capture of the sky asked. */
export const DRAWN = { sky: 0, epoch: 1 }
/** Neither: a write of what is held already. */
export const NOTHING = { sky: 0, epoch: 0 }

/** The environment with air, and the fog where `fogged`. */
export const airOf = (fogged: boolean): SceneEnvironment => ({
  exposure: 1,
  atmosphere: validateSceneAtmosphere(true),
  ...(fogged ? { fog: {} } : {}),
})

/** A store under air, with the fog where `fogged`, holding `lights` added in that order. */
export function storeUnderAir(fogged: boolean, lights: readonly SceneLight[]) {
  const store = createSceneLightStore()
  store.setEnvironment(airOf(fogged))
  for (const light of lights) store.add(light)
  return store
}
