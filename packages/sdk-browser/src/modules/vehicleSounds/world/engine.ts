/**
 * The vehicle sounds' world door to the core: a world's vehicle sounds, their buffers the page's
 * (`createWorldVehicleSounds`), the module's life that turns them (`createVehicleSoundsLife`), and
 * their binding to the world's scene, clock and settings (`followWorldVehicleSounds`). It reaches
 * none of the voicing, which the physics' page side runs through its own door
 * (`sdk-core/src/modules/vehicleSounds/voicing/engine.ts`).
 */
export { createVehicleSoundsLife, createWorldVehicleSounds } from './life.ts'
export { followWorldVehicleSounds } from './follow.ts'
