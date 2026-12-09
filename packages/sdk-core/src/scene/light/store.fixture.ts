// The light of the store tests and the helpers reading its packed words.
import { LIGHT_FIELD, baseOf } from './fields.ts'
import { type SceneLightStore } from './store.ts'
import { LIGHT_CHANNELS_SHIFT, type SceneLight } from './contracts.ts'

/** The kind word of light `id` as the store packs it (`LIGHT_FIELD.kind`): a whole number held in the bits of its float, read through the
 *  words of the same buffer. */
export const kindWord = (store: SceneLightStore, id: string) =>
  new Uint32Array(store.packed.buffer)[baseOf(store.slotOf(id)) + LIGHT_FIELD.kind]!
/** The four contact lanes of light `id` as the store packs them (`LIGHT_FIELD.contactGi`): the
 *  length, the casting and non-casting intensities, the indirect factor. */
export const contactLanes = (store: SceneLightStore, id: string) => {
  const at = baseOf(store.slotOf(id)) + LIGHT_FIELD.contactGi
  return [...store.packed.slice(at, at + 4)]
}
/** The rank and the flags of a kind word: the bits under the channels. */
export const rankAndFlags = (word: number) => word % 2 ** LIGHT_CHANNELS_SHIFT

/** A white sun shining straight down, of intensity 1, casting no shadow, its id `sun`: `extra` names what a test changes. */
export const sunLight = (extra: Partial<SceneLight> = {}): SceneLight => ({
  id: 'sun',
  kind: 'directional',
  direction: [0, -1, 0],
  color: [1, 1, 1],
  intensity: 1,
  castsShadow: false,
  ...extra,
})

/** A white lamp at the origin, of intensity 1 and range 10, casting no shadow, its id `lamp`: `extra`
 *  names what a test changes. */
export const pointLight = (extra: Partial<SceneLight> = {}): SceneLight => ({
  id: 'lamp',
  kind: 'point',
  position: [0, 0, 0],
  color: [1, 1, 1],
  intensity: 1,
  range: 10,
  castsShadow: false,
  ...extra,
})

/** The four words of the atmosphere's block `at` as the store packs them (`ATMOSPHERE_SLOT`). */
export const atmosphereBlock = (store: SceneLightStore, at: number) =>
  Array.from(store.atmospherePacked.subarray(at * 4, at * 4 + 4))

export const LIGHT: SceneLight = {
  id: 'l0',
  kind: 'point',
  position: [1, 2, 3],
  color: [1, 0.5, 0.25],
  intensity: 4,
  range: 10,
  castsShadow: true,
}

/** A rectangle light of 2 × 1 m 2 m up, facing down, which names no picture. */
export const RECT: SceneLight = {
  id: 'r0',
  kind: 'rect',
  color: [1, 1, 1],
  castsShadow: false,
  position: [0, 2, 0],
  direction: [0, -1, 0],
  right: [1, 0, 0],
  size: [2, 1],
  range: 10,
  intensity: 5,
}
