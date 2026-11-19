/**
 * The door of the tyre marks' laying, which the physics' page side alone reads
 * (`sdk-browser/src/physics/vehicles/vehicles.ts`): a vehicle made in the simulation, its wheels'
 * widths read as the physics was given them (`vehicleMarksMade`); the marks its wheels leave after
 * each step (`layVehicleMarks`); and its removal, its tracks let go (`dropVehicleMarks`). Apart from
 * the ring's light door (`../ring/engine.ts`), which the core and the renderer read, so neither
 * holds the laying. The vehicle sounds' voicing, which the physics' page side runs beside it, hears
 * a tyre squeal by the rubber it would lay: by the vehicle's marks (`resolveVehicleMarks`) and its
 * wheels' grounds and tyre's law, read once a step for both (`heardWheelGrounds`, `WHEEL_GROUND`).
 */
export { dropVehicleMarks, layVehicleMarks, vehicleMarksMade } from '../ring/layMarks.ts'
export { resolveVehicleMarks, type VehicleMarks } from '../ring/vehicleMarksRead.ts'
export {
  groundsOf,
  heardWheelGrounds,
  WHEEL_GROUND,
  WHEEL_GROUND_WORDS,
} from '../ring/wheelGrounds.ts'
