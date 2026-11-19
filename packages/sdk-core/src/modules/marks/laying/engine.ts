/**
 * The door of the tyre marks' laying, which the physics' page side alone reads
 * (`sdk-browser/src/physics/vehicles/vehicles.ts`): a vehicle made in the simulation, its wheels'
 * widths read as the physics was given them (`vehicleMarksMade`); the marks its wheels leave after
 * each step (`layVehicleMarks`); and its removal, its tracks let go (`dropVehicleMarks`). Apart from
 * the ring's light door (`../ring/engine.ts`), which the core and the renderer read, so neither
 * holds the laying. The vehicle sounds' voicing, which the physics' page side runs beside it, reads
 * the ground a wheel touches as the laying does (`readGround`, `readGroundShares`, into a wheel's
 * `TRACK` words) and the slide a tyre marks from (`resolveVehicleMarks`).
 */
export { dropVehicleMarks, layVehicleMarks, vehicleMarksMade } from '../ring/layMarks.ts'
export { readGround, readGroundShares } from '../ring/groundMarks.ts'
export { TRACK, TRACK_WORDS } from '../ring/markStore.ts'
export { resolveVehicleMarks } from '../ring/vehicleMarks.ts'
