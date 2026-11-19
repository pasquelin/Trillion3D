/** The vehicle part's light door to the rest of the engine: a vehicle's driver and its input, which
 *  the avatar and the controls read, types alone; and what the tyre marks read of a vehicle after
 *  each step — the vehicle, its wheels (`wheelsOf`), and where each wheel's words and its tyre's
 *  stand in the words the physics writes (`WHEEL_AT`, `WHEEL_TYRE_AT`, `WHEEL_TYRE_WORDS`)
 *  (`check:module-borders`). */
export type { Vehicle, VehicleDriver, VehicleInput } from './vehicle.ts'
export { WHEEL_AT, WHEEL_TYRE_AT, WHEEL_TYRE_WORDS } from './vehicleLayout.ts'
export { wheelsOf } from './vehicleWheels.ts'
