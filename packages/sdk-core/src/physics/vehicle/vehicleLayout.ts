/**
 * The vehicles' word layouts, shared with
 * `packages/physics-jolt-wasm/drivers/jolt/vehicle/vehicles.cpp`, `vehicleSettings.cpp` and
 * `vehicleTune.cpp`; part of `PHYSICS_LAYOUT_VERSION` (`../layout.ts`), which a change here bumps.
 * The bounds the core reads as it makes and checks a vehicle are declared apart
 * (`./vehicleBounds.ts`) and re-exported here, so the core reaches none of these words; the digest
 * and the module's header read them all here.
 */
import { WHEEL_TYRE_WORDS } from './vehicleBounds.ts'

export {
  GRIP_POINTS,
  MAX_ANTI_ROLL_BARS,
  MAX_DIFFERENTIALS,
  MAX_GEARS,
  TORQUE_POINTS,
  WHEEL_TYRE_WORDS,
} from './vehicleBounds.ts'

/** Vehicle kinds of the VEHICLE command, each on the module's `VehicleConstraint` and its
 *  controller. */
export const VEHICLE = { car: 0, motorcycle: 1, tracked: 2 } as const
/** The words of each differential and anti-roll bar in the VEHICLE command. */
export const DIFFERENTIAL_WORDS = 6
export const ANTI_ROLL_BAR_WORDS = 3
/** What casts a vehicle's wheels to their ground (`VehicleSpec.wheelCast`), and its gearbox. */
export const WHEEL_CAST = { ray: 0, sphere: 1, cylinder: 2 } as const
export const GEARBOX = { automatic: 0, manual: 1 } as const

/**
 * VEHICLE makes a vehicle, VEHICLE_TUNE sets a made one's live fields in place (`vehicle.set`):
 * the same words, `op, id, kind, body, wheel count, words` — `words` the whole command's —, then
 * the machine's floats at `VEHICLE_AT`, each in `VehicleSpec`'s unit (a flag 1 or 0; `NOT_GIVEN`
 * where an optional value is left to the module's rule), then its counted lists, each a count and
 * its items — the torque curve's `[rpm / maxRPM, torque / peak]` points, the gears, the reverse
 * gears (positive, the module negates them), the differentials (`DIFFERENTIAL_WORDS`: left, right,
 * ratio, split, limited slip, torque share; a count of `NOT_GIVEN` makes them from the driven
 * wheels) and the anti-roll bars (`ANTI_ROLL_BAR_WORDS`: left, right, stiffness; `NOT_GIVEN` makes
 * them from `antiRoll`) —, then each wheel: its words at `WHEEL_AT`, then its longitudinal and its
 * lateral grip points, `[slip, friction]` each. A wheel's values are its own where `wheelSpecs`
 * gives them, else the vehicle's (`vehicleWheels.ts`). A tune whose kind or wheel count is not the
 * vehicle's is ignored.
 */
export const VEHICLE_AT = {
  op: 0,
  id: 1,
  kind: 2,
  body: 3,
  wheels: 4,
  words: 5,
  torquePerKg: 6,
  maxTorque: 7,
  idleRpm: 8,
  maxRpm: 9,
  engineInertia: 10,
  engineDamping: 11,
  gearbox: 12,
  shiftUpRpm: 13,
  shiftDownRpm: 14,
  clutch: 15,
  switchTime: 16,
  clutchReleaseTime: 17,
  switchLatency: 18,
  finalDrive: 19,
  steerTime: 20,
  brakeGrip: 21,
  antiRoll: 22,
  limitedSlip: 23,
  centreLimitedSlip: 24,
  maxPitchRollAngle: 25,
  enabled: 26,
  solverPriority: 27,
  velocitySteps: 28,
  positionSteps: 29,
  wheelTestInterval: 30,
  wheelCast: 31,
  wheelCastRounding: 32,
  maxWheelSlope: 33,
  /** A flag, then x, y, z. */ gravity: 34,
  trackTurn: 38,
  trackInertia: 39,
  trackDamping: 40,
  trackBrakeTorque: 41,
  /** The left track's driven wheel, then the right's. */ sprockets: 42,
  maxLean: 44,
  leanFrequency: 45,
  leanDamping: 46,
  leanStiffness: 47,
  leanDampingRate: 48,
  leanIntegral: 49,
  leanIntegralDecay: 50,
  leanSmoothing: 51,
  leanControl: 52,
  leanSteerLimit: 53,
  rollingResistance: 54,
  airDrag: 55,
  engineBraking: 56,
  coastBrake: 57,
  pedalTime: 58,
  centreTime: 59,
  steerGrip: 60,
  tractionLimit: 61,
  antiLock: 62,
} as const
/** Words of VEHICLE (and VEHICLE_TUNE) before its lists: the header and `VEHICLE_AT`. */
export const VEHICLE_WORDS = 63
/** Words of the header the module reads as whole words; the rest are floats. */
export const VEHICLE_HEAD_WORDS = 6

/** Each wheel's words, in the body's own frame, its scale applied. */
export const WHEEL_AT = {
  x: 0,
  y: 1,
  z: 2,
  radius: 3,
  width: 4,
  /** `WHEEL_ROLE`'s bits. */ role: 5,
  suspensionFrequency: 6,
  suspensionDamping: 7,
  suspensionStiffness: 8,
  suspensionDampingRate: 9,
  suspensionTravel: 10,
  suspensionPreload: 11,
  /** x, y, z. */ suspensionDirection: 12,
  /** x, y, z. */ steeringAxis: 15,
  camber: 18,
  toe: 19,
  /** A flag, then x, y, z. */ suspensionForcePoint: 20,
  /** Its own lock: the vehicle's on a steered wheel, else 0, where `wheelSpecs` gives none. */
  maxSteerAngle: 24,
  brakeTorque: 25,
  handbrakeTorque: 26,
  wheelInertia: 27,
  wheelDamping: 28,
  grip: 29,
  trackGrip: 30,
  trackSlide: 31,
  /** The counts of its longitudinal then lateral grip points, which follow its words. */
  longitudinalGrip: 32,
  lateralGrip: 33,
} as const
export const WHEEL_WORDS = 34
/** An optional value left to the module's own rule: an engine's inertia scaled by its torque, a
 *  brake's torque from `brakeGrip`, a track's inertia from its mass, the rearmost wheel as a
 *  sprocket, the vehicle's lists made from its wheels, a spring by its frequency. */
export const NOT_GIVEN = -1

/** Words of UNVEHICLE, and of DRIVE: `op, id, throttle, brake, steer, handbrake, gear, clutch`. */
export const UNVEHICLE_WORDS = 2
export const DRIVE_WORDS = 8
/** A wheel's role bits: it steers, the engine drives it, the handbrake holds it; on a tracked
 *  vehicle, the track's driven wheel (its sprocket). */
export const WHEEL_ROLE = { steers: 1, driven: 2, handbrake: 4, sprocket: 8 } as const
/**
 * The vehicles' state after a step (the module's `vehicles()`): per vehicle `id, wheel count,
 * speed (m/s forward), rpm, gear, throttle, mass, limiting` — the throttle its engine applied over
 * the step, the share of its full-throttle torque at its speed it drove with (0 to 1: a car's or a
 * motorcycle's after an automatic's shift cut, the traction limit, the limiter and a shift's blip,
 * a tracked vehicle's its pedal), its body's mass as the simulation weighs it (kg, from its density
 * where the page gave none), whether its limiter cut its engine over the step (1 or 0: a car's or a
 * motorcycle's torque cut to hold its redline, a tracked vehicle's engine driven at the redline its
 * controller clamps it to) —, then each wheel's pose in the body's frame (`WHEEL_POSE_WORDS`: `x, y, z,
 * qx, qy, qz, qw`), then each wheel's tyre (`WHEEL_TYRE_WORDS`, at `WHEEL_TYRE_AT`): whether it
 * touches ground (1 or 0), its compression (0 at full droop, 1 at full bump), its longitudinal slip
 * ratio and its lateral slip angle (radians; 0 on a tracked vehicle), its spin (rad/s), the contact
 * point in the world and the engine id of the body it touches (`NO_INDEX`: none), the ground's
 * normal there in the world, the tyre's load (N), its tread's slide over the ground along the
 * wheel — its rim's speed less the ground's under it, m/s: above 0 spinning, below 0 braked or
 * locked — and across it (m/s, to the wheel's right), and the rank of the terrain material it
 * touches (−1: none, its ground no height field). Off the ground, the normal, the load and the
 * slides are 0. The poses lead, one after another, so that a drawer copies them whole. A vehicle
 * at rest is written only as it comes to rest (`vehicles.cpp`), asleep, its tyres sliding nowhere.
 */
export const VEHICLE_STATE_WORDS = 8
export const WHEEL_POSE_WORDS = 7
export const WHEEL_TYRE_AT = {
  onGround: 0,
  compression: 1,
  longitudinalSlip: 2,
  lateralSlip: 3,
  angularVelocity: 4,
  contactPoint: 5,
  contactBody: 8,
  normalX: 9,
  normalY: 10,
  normalZ: 11,
  load: 12,
  slideAlong: 13,
  slideAcross: 14,
  groundMaterial: 15,
} as const
/** Words of each wheel in a vehicle's state, its pose's and its tyre's. */
export const WHEEL_STATE_WORDS = WHEEL_POSE_WORDS + WHEEL_TYRE_WORDS
