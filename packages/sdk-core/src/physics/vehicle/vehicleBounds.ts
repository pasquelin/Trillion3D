/**
 * The bounds of the vehicles' word layouts that the core reads as it makes and checks a vehicle:
 * the most points and items of its lists (`vehicle.set`'s refusals) and the words of a wheel's tyre
 * (`Vehicle`'s own copy of them). Part of the layouts, which `./vehicleLayout.ts` re-exports, so
 * the layouts' digest and the module's header read them there (`../layoutDigest.ts`,
 * `scripts/build/shared-rules/layout.ts`); declared apart so the core reaches none of the
 * commands' and states' words, which the physics family alone writes and reads (not-in-core, the
 * simulated vehicle).
 */

/** The most points of an engine's torque curve, and of the gears forward or in reverse. */
export const TORQUE_POINTS = 16
export const MAX_GEARS = 16
/** The most points of a tyre's grip curve, along it and across it. */
export const GRIP_POINTS = 8
/** The most differentials and anti-roll bars a vehicle is given (`differentials`,
 *  `antiRollBars`). */
export const MAX_DIFFERENTIALS = 8
export const MAX_ANTI_ROLL_BARS = 8
/** Words of each wheel's tyre in the vehicles' state after a step (`WHEEL_TYRE_AT`,
 *  `./vehicleLayout.ts`). */
export const WHEEL_TYRE_WORDS = 16
