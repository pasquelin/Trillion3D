import {
  GRIP_POINTS,
  MAX_ANTI_ROLL_BARS,
  MAX_DIFFERENTIALS,
  MAX_GEARS,
  TORQUE_POINTS,
} from './vehicleLayout.ts'
import type { VehicleSpec } from './vehicleSpec.ts'

/**
 * The most items each list of a `VehicleSpec` holds, by its name.
 *
 * These are the physics module's own bounds, past which `vehicle.*` and `vehicle.set` refuse
 * (`vehicleRefusals.ts`), shared with its words (`vehicleLayout.ts`). `wheelSpecs` holds as many
 * as the vehicle's wheels, no table's. A tool writing a spec reads it (`trillion3d/llm`); the
 * core, whose refusals read the bounds themselves, never loads it.
 */
export const VEHICLE_LIST_LIMITS = Object.freeze({
  /** The most points of the engine's torque curve: `TORQUE_POINTS`, the words' shared constant. */
  torqueCurve: TORQUE_POINTS,
  /** The most forward gears of the gearbox: `MAX_GEARS`, the words' shared constant. */
  gears: MAX_GEARS,
  /** The most reverse gears of the gearbox: `MAX_GEARS`, the same constant as the forward ones. */
  reverseGears: MAX_GEARS,
  /** The most differentials a vehicle is given: `MAX_DIFFERENTIALS`, the words' shared constant. */
  differentials: MAX_DIFFERENTIALS,
  /** The most anti-roll bars a vehicle is given: `MAX_ANTI_ROLL_BARS`, the words' shared constant. */
  antiRollBars: MAX_ANTI_ROLL_BARS,
  /** The most points of a tyre's grip curve along it: `GRIP_POINTS`, the words' shared constant. */
  longitudinalGrip: GRIP_POINTS,
  /** The most points of a tyre's grip curve across it: `GRIP_POINTS`, the same constant as along. */
  lateralGrip: GRIP_POINTS,
} satisfies Partial<Record<keyof VehicleSpec, number>>)
