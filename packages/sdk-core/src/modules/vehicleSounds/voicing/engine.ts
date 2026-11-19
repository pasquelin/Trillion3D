/**
 * The door of the vehicles' voicing, which the physics' page side alone reads
 * (`sdk-browser/src/physics/vehicles/vehicles.ts`): the sounds a vehicle makes after each tick
 * (`voiceVehicle`), and its removal, its sounds let go (`dropVehicleVoices`). Apart from the
 * world's store (`../store/soundStore.ts`), which the module's world side reads from within it
 * (`sdk-browser/src/modules/vehicleSounds/world/`), so the core holds neither the voicing nor the
 * drawing of samples.
 */
export { dropVehicleVoices, voiceVehicle } from './voiceVehicle.ts'
