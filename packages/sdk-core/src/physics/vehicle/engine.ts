/** The vehicle part's light door to the rest of the engine: a vehicle's driver and its input, which
 *  the avatar and the controls read, types alone; and what the tyre marks read of a vehicle after
 *  each step — the vehicle, its wheels (`wheelsOf`), and where each wheel's words and its tyre's
 *  stand in the words the physics writes (`WHEEL_AT`, `WHEEL_TYRE_AT`, `WHEEL_TYRE_WORDS`); and
 *  the machines' masses (`VEHICLE_MASSES`), which the vehicle sounds weigh a knock by
 *  (`check:module-borders`). */
export type { Vehicle, VehicleDriver, VehicleInput } from './vehicle.ts'
export { WHEEL_AT, WHEEL_TYRE_AT, WHEEL_TYRE_WORDS } from './vehicleLayout.ts'
export { wheelsOf } from './vehicleWheels.ts'
// The machines' masses, by kind: the mass a vehicle's body is read at where the page gave none,
// as its knocks are weighed (the vehicle sounds' voicing).
export { VEHICLE_MASSES } from './vehicleSpec.ts'
