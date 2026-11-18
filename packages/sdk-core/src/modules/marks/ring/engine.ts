/**
 * The tyre marks' ring's light door to the rest of the engine, in the core: what a vehicle's step
 * lays (`layVehicleMarks`, which the physics' page side calls after each step), a vehicle's own
 * options and their check (`VehicleMarksOptions`, `vehicleMarksFault`, which `vehicle.set` reads),
 * the world's marks a session reads (`MarkStore`, the module's gate), how many nodes they hold
 * (`marksHeldIn`, the engine stats' count) and their clear (`clearMarks`, `world.clearMarks`). It
 * reaches none of the marks' pass, which loads behind the code families (`check:module-borders`).
 */
export { layVehicleMarks } from './layMarks.ts'
export { clearMarks, marksHeldIn, type MarkStore } from './markStore.ts'
export { vehicleMarksFault, type VehicleMarksOptions } from './vehicleMarks.ts'
