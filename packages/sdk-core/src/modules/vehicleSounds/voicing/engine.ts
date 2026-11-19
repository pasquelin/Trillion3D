/**
 * The door of the vehicles' voicing, which the physics' page side alone reads
 * (`sdk-browser/src/physics/vehicles/vehicles.ts`): the sounds a vehicle makes after each tick
 * (`voiceVehicle`), and its removal, its sounds let go (`dropVehicleVoices`). Apart from the
 * store's light door (`../store/engine.ts`), which the world reads, so the core holds neither the
 * voicing nor the drawing of samples.
 */
export { dropVehicleVoices, voiceVehicle } from './voiceVehicle.ts'
