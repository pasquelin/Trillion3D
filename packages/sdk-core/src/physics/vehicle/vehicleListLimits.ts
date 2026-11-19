import {
  GRIP_POINTS,
  MAX_ANTI_ROLL_BARS,
  MAX_DIFFERENTIALS,
  MAX_GEARS,
  TORQUE_POINTS,
} from './vehicleLayout.ts'
import type { VehicleSpec } from './vehicleSpec.ts'

/** The most items each list of a `VehicleSpec` holds, by its name: the physics module's own,
 *  past which `vehicle.*` and `vehicle.set` refuse (`vehicleRefusals.ts`), shared with its words
 *  (`vehicleLayout.ts`: `TORQUE_POINTS`, `MAX_GEARS`, `GRIP_POINTS`, `MAX_DIFFERENTIALS`,
 *  `MAX_ANTI_ROLL_BARS`). `wheelSpecs` holds as many as the vehicle's wheels, no table's. A tool
 *  writing a spec reads it (`trillion3d/llm`); the core, whose refusals read the bounds themselves,
 *  never loads it. */
export const VEHICLE_LIST_LIMITS = Object.freeze({
  torqueCurve: TORQUE_POINTS,
  gears: MAX_GEARS,
  reverseGears: MAX_GEARS,
  differentials: MAX_DIFFERENTIALS,
  antiRollBars: MAX_ANTI_ROLL_BARS,
  longitudinalGrip: GRIP_POINTS,
  lateralGrip: GRIP_POINTS,
} satisfies Partial<Record<keyof VehicleSpec, number>>)
