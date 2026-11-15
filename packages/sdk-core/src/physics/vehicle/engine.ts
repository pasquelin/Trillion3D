/** The vehicle part's light door to the rest of the engine: a vehicle's driver and its input, which
 *  the pawn and the controls read, and its layout's words, whole, which the build's generator
 *  prints into the module's header (`check:module-borders`). */
export type { VehicleDriver, VehicleInput } from './vehicle.ts'
export * as vehicleLayout from './vehicleLayout.ts'
