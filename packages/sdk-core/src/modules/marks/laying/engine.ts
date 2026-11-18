/**
 * The door of the tyre marks' laying, which the physics' page side alone reads
 * (`sdk-browser/src/physics/vehicles/vehicles.ts`): a vehicle made in the simulation, its wheels'
 * widths read as the physics was given them (`vehicleMarksMade`); the marks its wheels leave after
 * each step (`layVehicleMarks`); and its removal, its tracks let go (`dropVehicleMarks`). Apart from
 * the ring's light door (`../ring/engine.ts`), which the core and the renderer read, so neither
 * holds the laying.
 */
export { dropVehicleMarks, layVehicleMarks, vehicleMarksMade } from '../ring/layMarks.ts'
