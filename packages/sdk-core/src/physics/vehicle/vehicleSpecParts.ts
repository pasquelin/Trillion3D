/*
 * The parts of a vehicle beyond its wheels (`VehicleSpec`): how the module holds and solves it,
 * how its wheels find their ground, its engine's inertia and its gearbox's kind, its
 * differentials and anti-roll bars as a game gives them, a motorcycle's lean controller and a
 * tracked vehicle's tracks, and how it answers its driver. Every default is the physics module's
 * own, but where a machine of `VEHICLE_SPECS` says otherwise and how it answers its driver, which
 * the module lacks (`vehicleSpec.ts` DRIVING); every one is set live by `vehicle.set` but the
 * sprockets, which make the vehicle again.
 */
import { DEG2RAD } from '../../../../math/src/constants.ts'
import type { VehicleVector } from './vehicleWheelSpec.ts'

/** A differential: the wheels it drives, its ratio, its split and its share of the engine. Its
 *  wheels are required; a field it is given without — a scene's or a tool's JSON — takes its
 *  default (`frozenSpec`). */
export interface VehicleDifferential {
  /** Its left wheel, an index of `wheels`; −1 for none (a motorcycle's rear wheel alone).
   *  Required: no default, the wheels being the vehicle's own. */
  readonly left: number
  /** Its right wheel, an index of `wheels`; −1 for none, not both. Required: no default. */
  readonly right: number
  /** The ratio of its wheels' turns to the gearbox's, above 0: by default the car's final drive
   *  (`VEHICLE_SPECS.car.finalDrive`, CAR), the physics module's own too. @defaultValue 3.42 */
  readonly ratio: number
  /** Its torque's share to the right wheel: 0 all left, 0.5 even, 1 all right; an open
   *  differential's even split by default, the physics module's own. @defaultValue 0.5 */
  readonly split: number
  /** Past this ratio of its faster wheel's speed over the slower's, all its torque goes to the
   *  slower: above 1 and finite, or `null` for none, an open differential. The physics module's
   *  own by default, as the vehicle's `limitedSlip` (THE REST). @defaultValue 1.4 */
  readonly limitedSlip: number | null
  /** Its share of the engine's torque, 0 and up, the shares of a vehicle's summing to 1: the
   *  whole engine's by default, the physics module's own — one differential alone. Each of two
   *  or more is given its own. @defaultValue 1 */
  readonly torqueShare: number
}

/** An anti-roll bar between two wheels of an axle. Its wheels are required; given without its
 *  stiffness, it takes its default (`frozenSpec`). */
export interface VehicleAntiRollBar {
  /** Its left wheel, an index of `wheels`. Required: no default. */ readonly left: number
  /** Its right wheel, another index of `wheels`. Required: no default. */ readonly right: number
  /** What it pushes per metre of their springs' difference, N/m, 0 and up: by default the car's
   *  (CAR, ANTI-ROLL 1), a bar as stiff as its springs — 1,470 kg on four wheels at 1.5 Hz,
   *  `367.5 kg × (2π × 1.5 Hz)²`, 32.6 kN/m —, within a road car's third to twice of them.
   *  @defaultValue 32600 */
  readonly stiffness: number
}

/** How the module holds and solves a vehicle, and how its wheels find their ground. */
export interface VehicleChassisSpec {
  /** The most the body's up may lean from the world's, radians, in (0, π]: past it the vehicle
   *  holds it there, never on its roof; π, the default, holds it nowhere.
   *  @defaultValue 3.141592653589793 @unit radians */
  maxPitchRollAngle: number
  /** Whether the vehicle acts: `false` leaves its body a plain body, wheels and engine idle.
   *  @defaultValue true */
  enabled: boolean
  /** Its rank among the constraints the solver takes in turn, a whole number 0 and up: the higher
   *  is taken later, so more surely held. @defaultValue 0 */
  solverPriority: number
  /** The solver's velocity iterations on it, 0 to 255; 0 takes the world's. @defaultValue 0 */
  velocitySteps: number
  /** The solver's position iterations on it, 0 to 255; 0 takes the world's. @defaultValue 0 */
  positionSteps: number
  /** Steps between two casts of a wheel to its ground while the vehicle moves, 0 to 255: 1 casts
   *  every step, more foresees the contact from the last cast between them (cheaper, coarser), 0
   *  never casts again, a wheel on ground or not; above 1, while a wheel stands on no ground,
   *  every wheel is cast at each step, a contact it has none of to foresee. @defaultValue 1 */
  wheelTestInterval: number
  /** What finds each wheel's ground: a ray down its spring (the cheapest; it drops into a gap a
   *  tyre spans), a sphere of the wheel's radius, or a cylinder of its radius and width; a
   *  tracked vehicle's is a ray. @defaultValue "cylinder" */
  wheelCast: 'ray' | 'sphere' | 'cylinder'
  /** A cylinder cast's rounding across the tyre, a share of the lesser of its half width and its
   *  radius, 0 to 1; refused beside another cast. A motorcycle's is 1. @defaultValue 0.1 */
  wheelCastRounding: number
  /** The steepest ground a ray or sphere cast stands a wheel on, radians, in (0, π/2]: steeper is
   *  a wall: 80° by default. Refused beside a cylinder cast.
   *  @defaultValue 1.3962634015954636 @unit radians */
  maxWheelSlope: number
  /** The vehicle's own gravity, m/s² along the world's axes, in place of the world's; `null` takes
   *  the world's. @defaultValue null @unit metresPerSecondSquared */
  gravity: VehicleVector | null
}

/** A vehicle's engine inertia, gearbox kind and reverse gears, its differentials and bars. */
export interface VehicleDrivelineSpec {
  /** The engine's moment of inertia about its shaft, kg·m², above 0; `null` scales it by the
   *  engine's peak torque, 5e-4 kg·m² per N·m, a real engine's (ENGINE).
   *  @defaultValue null @unit kilogramSquareMetres */
  engineInertia: number | null
  /** The share of its spin the engine loses each second to a drag of its own, 0 and up, its
   *  throttle shut: a car's or a motorcycle's loses less as its throttle opens, none at full, its
   *  torque curve a dyno's, its friction in it. None on a car or a motorcycle, whose friction is
   *  all `engineBraking`'s (ENGINE BRAKING); the physics module's own 0.2 on a tracked vehicle. */
  engineDamping: number
  /** An automatic gearbox shifts at `shiftUpRPM` and `shiftDownRPM`; a manual one stays in the
   *  gear the driver puts it in (`drive({ gear, clutch })`). @defaultValue "automatic" */
  gearbox: 'automatic' | 'manual'
  /** The reverse gears' ratios, positive, the first the driver's −1, 1 to
   *  `VEHICLE_LIST_LIMITS.reverseGears`, in place of `reverse`, which may not be given beside
   *  them; `null` is the one of `reverse`. @defaultValue null */
  reverseGears: readonly number[] | null
  /** The differentials, up to `VEHICLE_LIST_LIMITS.differentials`, in place of the ones made from
   *  the driven wheels (one an axle, each an even share), which `drive`, `limitedSlip` and
   *  `finalDrive` make and so may not be given beside them; a car's or a motorcycle's.
   *  @defaultValue null */
  differentials: readonly VehicleDifferential[] | null
  /** The limited slip of the differentials made from the driven wheels: above 1 and finite, or
   *  `null` for none, open ones. A car's or a motorcycle's. @defaultValue 1.4 */
  limitedSlip: number | null
  /** Between the differentials, past this ratio of their speeds the slower takes all the torque:
   *  above 1 and finite, or `null` for none, open. A car's or a motorcycle's.
   *  @defaultValue 1.4 */
  centreLimitedSlip: number | null
  /** Anti-roll bars, up to `VEHICLE_LIST_LIMITS.antiRollBars`, in place of those `antiRoll`
   *  makes, which may not be given beside them; a car's only. @defaultValue null */
  antiRollBars: readonly VehicleAntiRollBar[] | null
}

/** A motorcycle's lean controller, which keeps it up and leans it into its turns. */
export interface VehicleLeanSpec {
  /** The lean controller's natural frequency, Hz, whatever the body's roll inertia; refused beside
   *  `leanStiffness`; 12.5 / 2π by default. @defaultValue 1.9894367886486917 @unit hertz */
  leanFrequency: number
  /** Its damping ratio, 0 and up. @defaultValue 1.25 */
  leanDamping: number
  /** The lean spring, N·m/rad, in place of the frequency and damping ratio, which may not be
   *  given beside it, and given with `leanDampingRate`; `null` keeps them. @defaultValue null */
  leanStiffness: number | null
  /** The lean damper, N·m·s/rad, given with `leanStiffness`. @defaultValue null */
  leanDampingRate: number | null
  /** An extra push by the lean's error summed over time, 0 and up: none by default. */
  leanIntegral: number
  /** How fast that sum fades while the wheels are off the ground, 0 and up: it keeps
   *  `e^(−decay t)` of itself. @defaultValue 4 */
  leanIntegralDecay: number
  /** How much of the last step's aim the lean keeps, 0 (none) up to 1, not reached.
   *  @defaultValue 0.8 */
  leanSmoothing: number
  /** Whether the lean controller holds the motorcycle up: `false` lets it fall.
   *  @defaultValue true */
  leanControl: boolean
  /** Whether the steering is held to what the speed allows without throwing it over.
   *  @defaultValue true */
  leanSteerLimit: boolean
}

/** A tracked vehicle's tracks. */
export interface VehicleTrackSpec {
  /** The wheels that drive the left track and the right one, indices of `wheels`, each on its
   *  side; `null` takes each side's rearmost. Changed, the vehicle is made again.
   *  @defaultValue null */
  sprockets: readonly [number, number] | null
  /** Each track's moment of inertia with its wheels at its sprocket, SI, above 0; `null` is TRACK
   *  MASS's. @defaultValue null */
  trackInertia: number | null
  /** The share of its speed each track loses each second to its rollers, 0 and up.
   *  @defaultValue 0.5 */
  trackDamping: number
  /** Each track's brake at its sprocket at full pedal, N·m; `null` locks it at `brakeGrip` under
   *  its side's weight. @defaultValue null @unit newtonMetres */
  trackBrakeTorque: number | null
}

/** How a vehicle answers its driver beyond the module's own controller (`vehicleSpec.ts` DRIVING):
 *  what slows it once the throttle lets go, how its pedals and its wheel move under keys, and how
 *  far its steered wheels turn at speed. */
export interface VehicleDrivingSpec {
  /** The share of the vehicle's weight its wheels resist rolling with, 0 and up, while they touch
   *  ground: a road tyre's on asphalt by default, 0.010 a car's, 0.015 a motorcycle's; a tracked
   *  vehicle's 0.015, its road wheels on its track. */
  rollingResistance: number
  /** The air's drag over the vehicle's mass, per metre, 0 and up: it loses this times its speed
   *  squared each second, half the air's density times its drag area over its mass. */
  airDrag: number
  /** What the engine resists with, its throttle closed, at its redline: a share of its peak
   *  torque, 0 and up, its friction and pumping; 0.22 of it at no speed, rising straight with the
   *  engine's speed, and less as the throttle opens. It holds the vehicle back through its gear. */
  engineBraking: number
  /** The deceleration, m/s², a vehicle with an automatic gearbox, both pedals released, comes to
   *  rest at once its gearbox has let go of its engine (in neutral), 0 and up: it slows to a stop
   *  where it would roll on free. @defaultValue 1 @unit metresPerSecondSquared */
  coastBrake: number
  /** Seconds a pedal takes from released to fully pressed, 0 and up; it lets go twice as fast, so
   *  a key tapped presses it part way. @defaultValue 0.2 @unit seconds */
  pedalTime: number
  /** Seconds the wheel takes from full lock back to centre, let go or turned the other way, 0 and
   *  up. @defaultValue 0.15 @unit seconds */
  centreTime: number
  /** The share of the steered tyres' grip full steering asks of them once the car rolls past a
   *  walk, 0 and up: its steered wheels turn at most this far into their grip from where their
   *  axle goes, never past it into a slide, and follow it as the car slides; 0 turns them to their
   *  lock whatever the speed. A car's only. @defaultValue 0.8 */
  steerGrip: number
  /** The share of its driven tyres' grip the throttle may ask of them, above 0 and finite: past it
   *  the throttle is held back, so they never spin; `null` holds none, the engine spinning them.
   *  A car's or a motorcycle's. @defaultValue 0.8 */
  tractionLimit: number | null
  /** The slip a braked tyre is held at past the slip its curve's peak ends at, a slip ratio, 0 and
   *  up, finite (0.10 on the default curve, 0.95 of its peak): above a walking pace each braked
   *  wheel is handed at each step the brake that brings it there, so the brakes never lock it and
   *  the vehicle steers as it stops, down to a walk; at a walking pace and below the whole brake
   *  holds it. `null` eases none, the brakes locking the wheels. A wheel the handbrake holds is
   *  never eased while it is pulled. A car's or a motorcycle's. @defaultValue 0.04 */
  antiLock: number | null
}

/** The physics module's own: what no machine of `VEHICLE_SPECS` sets otherwise (THE REST). */
export const VEHICLE_MODULE_OWN = {
  maxPitchRollAngle: Math.PI,
  enabled: true,
  solverPriority: 0,
  velocitySteps: 0,
  positionSteps: 0,
  wheelTestInterval: 1,
  wheelCast: 'cylinder',
  wheelCastRounding: 0.1,
  maxWheelSlope: 80 * DEG2RAD,
  gravity: null,
  engineInertia: null,
  engineDamping: 0.2,
  gearbox: 'automatic',
  reverseGears: null,
  differentials: null,
  limitedSlip: 1.4,
  centreLimitedSlip: 1.4,
  antiRollBars: null,
  suspensionStiffness: null,
  suspensionDampingRate: null,
  suspensionPreload: 0,
  suspensionDirection: [0, -1, 0],
  suspensionForcePoint: null,
  steeringAxis: [0, 1, 0],
  camber: 0,
  toe: 0,
  brakeTorque: null,
  handbrakeTorque: null,
  wheelInertia: 0.9,
  wheelDamping: 0.2,
  longitudinalGrip: [
    [0, 0],
    [0.06, 1.2],
    [0.2, 1],
  ],
  lateralGrip: [
    [0, 0],
    [3 * DEG2RAD, 1.2],
    [20 * DEG2RAD, 1],
  ],
  grip: 1,
  leanIntegral: 0,
  leanIntegralDecay: 4,
  leanSmoothing: 0.8,
  leanControl: true,
  leanSteerLimit: true,
  sprockets: null,
  trackInertia: null,
  trackDamping: 0.5,
  trackBrakeTorque: null,
  wheelSpecs: [],
} as const
