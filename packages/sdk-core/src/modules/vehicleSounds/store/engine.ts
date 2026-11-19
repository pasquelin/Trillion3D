/**
 * The vehicle sounds' store's light door to the rest of the engine: a world's vehicle sounds, which
 * its life turns (`on`) and its settings and clock are followed into (`sdk-browser`'s
 * `modules/vehicleSounds/world/`), found by its scene. It reaches neither the voicing nor the
 * drawing of samples, which the physics' page side runs through its own door
 * (`../voicing/engine.ts`).
 */
export {
  createVehicleSoundsStore,
  holdVehicleSounds,
  writeVehicleSoundsSettings,
  type BufferMaker,
  type VehicleSoundsStore,
} from './soundStore.ts'
