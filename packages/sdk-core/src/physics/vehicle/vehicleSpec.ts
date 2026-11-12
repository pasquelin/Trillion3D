import { DEG2RAD } from '../../../../math/src/constants.ts'
import { minOf } from '../../../../math/src/sequence/lists.ts'
/*
 * THE VEHICLES A BODY STARTS AS: three machines of real classes — a sports car, a street
 * motorcycle, a battle tank —, every number read from a production machine of its class or
 * declared as a game's choice, never tuned on a scene. The engine's torque is given per kilogram
 * of the body and the brakes' from its weight, so a body of any mass drives as the machine does.
 * The tyre slip curves and the wheels' inertia are the physics module's defaults. A game that knows
 * its engine in N·m gives `maxTorque` instead, the same at any mass; the wheels' radius and width
 * are read from their bounds unless `wheelRadius` and `wheelWidth` give them, as the reference's
 * wheel does.
 *
 * - CAR, a front-engined two-seat sports car, rear-wheel drive: a 5.7-litre V8 of 475 N·m peak
 *   at 4,400 rpm of a 6,000 rpm redline, peak power at 5,600 rpm, idling at 700 rpm; 1,470 kg at
 *   the kerb, so 0.32 N·m per kilogram. Its torque stays within 80 % of the peak from idle to the
 *   redline (the engine's dyno curve). A six-speed manual gearbox: 2.66, 1.78, 1.30, 1.00, 0.74,
 *   0.50, reverse 2.90, final drive 3.42.
 * - MOTORCYCLE, a 900 cm³ four-cylinder street motorcycle: 84 N·m
 *   at 7,000 rpm of a 9,500 rpm redline, peak power at 9,000, idling at 1,100; 239 kg dry and a
 *   rider of 80 kg (`HUMAN_BODY.mass`), so 0.26 N·m per kilogram. Six-speed ratios, primary and
 *   final drive (1.93 × 40 / 16), read from the bike's gear table.
 * - TRACKED, a main battle tank of 61.3 t driven by a 1,500 hp gas turbine: 5,090 N·m, so 0.083
 *   N·m per kilogram; a free turbine's torque is highest at stall and about halves by its rated
 *   speed. Four forward gears and the track's final drive of 6, estimated
 *   from that tank.
 * - ENGINE inertia: the physics module's default engine is 0.5 kg·m² for 500 N·m; an engine's rotating mass, and
 *   the friction its damping stands for, grow with its size, so the inertia is scaled by the
 *   engine's torque. Left at 0.5, a motorcycle's damping alone ate half its torque. It is never
 *   below the reference's least rev-up inertia, 0.01 kg·m² (`EngineRevUpMOI`): the module
 *   divides each step by it, and an engine of no torque (`maxTorque: 0`) still turns, idling.
 * - SHIFTS: an automatic gearbox at full throttle shifts up at the engine's peak power, or at 90 %
 *   of the redline when the power peaks there (the turbine), since the governor stops the engine
 *   at it; and down below the speed the largest ratio step lands at, less a tenth, so a shift
 *   never hunts back. The module shifts up only while no driven wheel spins.
 * - SHIFT TIMES, the physics module's own (its `VehicleTransmissionSettings`): a shift takes
 *   0.5 s, the clutch then takes 0.3 s to grip and 0.5 s pass before the next shift. The module's
 *   own default gearbox is five gears, 2.66 to 0.74; the car's sixth, 0.50, is kept on purpose
 *   (a game wanting five gives `gears`). The module has no final-drive ratio on its gearbox: it
 *   is the differentials' (`finalDrive`).
 * - CLUTCH, the physics module's default values: 10 for the car, 2 for the motorcycle. A tracked hull has
 *   none: the tracked controller couples its engine to the tracks without reading one.
 * - AN OPTION A KIND NEVER READS is refused on it (`VEHICLE_UNREAD_OPTIONS`), never silently dropped:
 *   a tracked vehicle's clutch, drive, turnRadius, antiRoll and maxLean; a motorcycle's drive,
 *   trackTurn and antiRoll; a car's trackTurn and maxLean.
 * - SUSPENSION: ride frequencies of 1.5 Hz for a sports car, 2 Hz for a motorcycle, 1 Hz for a
 *   heavy tracked hull; a damping ratio of 0.5, between ride comfort's 0.25 and the 0.7 of a race
 *   car. Wheel travel 0.2 m for a car
 *   (150 to 250 mm), 0.13 m for a motorcycle's fork, 0.3 m for a tracked hull's torsion bars.
 *   The module makes each spring as stiff as its frequency asks of the body's mass felt at that wheel,
 *   and the suspension is hung so that under the body's weight each wheel rests where the page
 *   placed it. A travel within the sag its frequency asks, `g / (2π f)²` (the static
 *   deflection), is refused: the wheel would rest past full bump, the body on its bump stops.
 * - ANTI-ROLL 1: a road car's bars range from a third of its axle's spring stiffness to twice it;
 *   a bar as stiff as its springs is within
 *   it. Each bar pushes with that stiffness in N/m (`vehicleSettings.cpp` barOf). Sensitivity, on the
 *   car of the tests at 0.84 g: 2.6° of roll with no bar, 1.1° at 0.5, 0.7° at 1, 0.4° at 2.
 * - STEERING: a road car turns in a 10 to 12 m kerb-to-kerb circle, a radius of 5.5 m; a road
 *   motorcycle's full lock fits a 5.5 m circle too. The steered wheels' lock is the angle that
 *   radius asks of the vehicle's own wheelbase, `asin(wheelbase / radius)`. A hand turns the wheel
 *   from centre to lock in 0.25 s (a step steer ramps in 0.1 to 0.2 s); keys are all or
 *   nothing, and a motorcycle steered at once falls.
 * - BRAKES: a road vehicle's brakes lock its wheels on dry asphalt, whose peak friction is about 1
 *   (0.8 to 1.0): each wheel brakes with the torque that locks it under its share of the weight,
 *   on Earth. The handbrake holds the rear wheels with twice that: it locks them outright.
 * - LEAN 45°: what a road tyre's shoulder allows a street motorcycle (45 to 50°). The lean
 *   controller leans the body towards the tyres' force at the module's default natural frequency and
 *   damping ratio (12.5 rad/s, 1.25), whatever the body's roll inertia; the tyre is rounded across
 *   likewise. In a steady turn it leans to 0.7 to 0.8 of `atan(v² / (r g))`: the
 *   controller's own righting impulse carries the rest of the turn.
 * - TRACKS grip their ground with a friction of 1 along and 0.5 across, the tractive and lateral
 *   resistance coefficients of a track on firm ground.
 * - TRACK MASS 0.05, a game's choice, declared: each track and its road wheels spin as a twentieth
 *   of the vehicle's mass at the sprocket's radius (`vehicleSettings.cpp` TRACK_MASS), an inertia of
 *   0.05 m r². Seen from the ground, that inertia adds 0.05 m to the mass the sprocket drives, so
 *   the hull's pull-away and a pivot turn's spin-up take 1 / 1.05 of the engine's force per
 *   kilogram. Sensitivity: doubled to 0.1 they are 4.5 % slower (1.05 / 1.10), halved to 0.025
 *   2.4 % faster (1.05 / 1.025); top speed and the pivot's final rate do not change.
 * - TRACK TURN 0.6, a game's choice, declared: steering slows the inner track
 *   to 0.6 of the outer; below 1 m/s the tracks turn opposite ways, a pivot turn.
 */

/** What a vehicle is made of: its engine, gearbox, suspension, steering and brakes, every
 *  default a real machine's (`VEHICLE_SPECS`). */
export interface VehicleSpec {
  /** Engine peak torque per kilogram of the body, N·m/kg. */ torquePerKg: number
  /** The engine's idle, rpm. @unit revolutionsPerMinute */ idleRPM: number
  /** The engine's redline, rpm. @unit revolutionsPerMinute */ maxRPM: number
  /** Up to five points `[rpm / maxRPM, torque / peak]`, rpm fractions rising. */
  torqueCurve: readonly (readonly [number, number])[]
  /** Up to six forward gear ratios, first gear first. */ gears: readonly number[]
  /** The reverse gear's ratio. */ reverse: number
  /** The final drive's ratio (a tracked vehicle's sprocket reduction). */ finalDrive: number
  /** The gearbox shifts up past this, rpm. @unit revolutionsPerMinute */ shiftUpRPM: number
  /** And down below this, rpm. @unit revolutionsPerMinute */ shiftDownRPM: number
  /** Seconds a shift takes, the engine driving nothing meanwhile (the physics module's
   *  `mSwitchTime`).
   *  @defaultValue 0.5 @unit seconds */
  switchTime: number
  /** Seconds the clutch takes to go from open to full grip after a shift (the physics module's
   *  `mClutchReleaseTime`). @defaultValue 0.3 @unit seconds */
  clutchReleaseTime: number
  /** Seconds to wait after the clutch is released before another shift (the physics module's
   *  `mSwitchLatency`). @defaultValue 0.5 @unit seconds */
  switchLatency: number
  /** Clutch torque per rad/s of slip, N·m·s; cars and motorcycles only, refused on a tracked
   *  vehicle: its engine drives its tracks without a clutch (the tracked controller). */
  clutch: number
  /** Ride frequency, Hz. @unit hertz */ suspensionFrequency: number
  /** Damping ratio, 0 (none) to 1 (critical). */ suspensionDamping: number
  /** Wheel travel from full droop to full bump, m; longer than the sag of the ride frequency on
   *  Earth, `9.81 / (2π suspensionFrequency)²`, or refused: past it the body rests on its bump
   *  stops. @unit metres */
  suspensionTravel: number
  /** Each anti-roll bar's stiffness over its axle's spring stiffness; 0 is none. Cars only,
   *  refused on a motorcycle (its two wheels share no axle) and a tracked vehicle (its wheels
   *  carry no bars). */
  antiRoll: number
  /** The full-lock turning radius, m; refused on a tracked vehicle, which steers by its
   *  tracks, and beside `maxSteerAngle`, which gives the lock directly. @defaultValue 5.5
   *  @unit metres */
  turnRadius: number
  /** The steered wheels' greatest angle, radians, in (0, π/2): the lock as the reference gives
   *  it, in place of `turnRadius`, which may not be given beside it; `null` reads the lock from
   *  `turnRadius` and the wheelbase. Refused on a tracked vehicle. @defaultValue null
   *  @unit radians */
  maxSteerAngle: number | null
  /** Seconds from centre to full lock. @unit seconds */ steerTime: number
  /** The friction the brakes lock the wheels at. */ brakeGrip: number
  /** A car's driven wheels; refused on a motorcycle (its rear wheel drives) and a tracked
   *  vehicle (the rearmost wheel of each track drives). */
  drive: 'front' | 'rear' | 'all'
  /** A tracked vehicle's inner track speed while steering on the move, over the outer's; at a
   *  standstill it pivots, its inner track reversed, whatever this ratio. Refused on a car or a
   *  motorcycle. */
  trackTurn: number
  /** A motorcycle's greatest lean, radians; refused on a car or a tracked vehicle. @unit radians */
  maxLean: number
  /** Engine peak torque, N·m, whatever the body's mass (the reference's `MaxTorque`), in place of
   *  `torquePerKg`, which may not be given beside it; 0 is no drive, as `torquePerKg: 0`; `null`
   *  takes `torquePerKg` times the body's mass. @defaultValue null @unit newtonMetres */
  maxTorque: number | null
  /** Every wheel's radius, m; `null` reads each wheel's from its bounds (half its height).
   *  @unit metres */
  wheelRadius: number | null
  /** Every wheel's width, m; `null` reads each wheel's from its bounds (its size along x).
   *  @unit metres */
  wheelWidth: number | null
}

/** The shift points of a gearbox (see SHIFTS). */
function shifts(peakPowerRPM: number, maxRPM: number, gears: readonly number[]) {
  const up = Math.min(peakPowerRPM, 0.9 * maxRPM)
  const step = minOf(gears.slice(1).map((ratio, i) => ratio / gears[i]))
  return { shiftUpRPM: up, shiftDownRPM: up * step * 0.9 }
}

const COMMON = {
  switchTime: 0.5,
  clutchReleaseTime: 0.3,
  switchLatency: 0.5,
  suspensionDamping: 0.5,
  antiRoll: 1,
  turnRadius: 5.5,
  maxSteerAngle: null,
  steerTime: 0.25,
  brakeGrip: 1,
  drive: 'rear',
  trackTurn: 0.6,
  maxLean: 45 * DEG2RAD,
  clutch: 10,
  maxTorque: null,
  wheelRadius: null,
  wheelWidth: null,
} as const

const CAR_GEARS = [2.66, 1.78, 1.3, 1.0, 0.74, 0.5]
const BIKE_GEARS = [2.27, 1.63, 1.3, 1.09, 0.96, 0.88]
const TRACK_GEARS = [4, 3, 2, 1]

/** The machine each kind of vehicle starts as. */
export interface VehicleSpecs {
  /** A front-engined two-seat sports car of 1,470 kg: rear-wheel drive, 0.32 N·m per kilogram,
   *  six gears. */
  car: VehicleSpec
  /** A 900 cm³ street motorcycle of 239 kg and its rider of 80 kg: rear-wheel drive, 0.26 N·m
   *  per kilogram, six gears. */
  motorcycle: VehicleSpec
  /** A main battle tank of 61.3 t: a gas turbine driving two tracks, 0.083 N·m per kilogram,
   *  four gears. */
  tracked: VehicleSpec
}

/** The three machines a vehicle starts as, by kind. */
export const VEHICLE_SPECS: Readonly<VehicleSpecs> = Object.freeze({
  car: Object.freeze<VehicleSpec>({
    ...COMMON,
    torquePerKg: 475 / 1470,
    idleRPM: 700,
    maxRPM: 6000,
    torqueCurve: [
      [0, 0.8],
      [0.25, 0.86],
      [4400 / 6000, 1],
      [1, 0.91],
    ],
    gears: CAR_GEARS,
    reverse: 2.9,
    finalDrive: 3.42,
    ...shifts(5600, 6000, CAR_GEARS),
    suspensionFrequency: 1.5,
    suspensionTravel: 0.2,
  }),
  motorcycle: Object.freeze<VehicleSpec>({
    ...COMMON,
    torquePerKg: 84 / (239 + 80),
    idleRPM: 1100,
    maxRPM: 9500,
    torqueCurve: [
      [0, 0.6],
      [7000 / 9500, 1],
      [1, 0.9],
    ],
    gears: BIKE_GEARS,
    reverse: 4,
    finalDrive: (1.93 * 40) / 16,
    ...shifts(9000, 9500, BIKE_GEARS),
    clutch: 2,
    suspensionFrequency: 2,
    suspensionTravel: 0.13,
  }),
  tracked: Object.freeze<VehicleSpec>({
    ...COMMON,
    torquePerKg: 5090 / 61300,
    idleRPM: 500,
    maxRPM: 4000,
    torqueCurve: [
      [0, 1],
      [1, 0.5],
    ],
    gears: TRACK_GEARS,
    reverse: 4,
    finalDrive: 6,
    ...shifts(4000, 4000, TRACK_GEARS),
    suspensionFrequency: 1,
    suspensionTravel: 0.3,
  }),
})

/** The options of a kind of vehicle that it never reads, each with why. */
export type VehicleUnreadOptions = {
  // Over the spec's own keys, never a `Record` of them: each keeps its comment in `VehicleSpec`.
  readonly [K in keyof VehicleSpec]?: string
}

/**
 * The options each kind of vehicle never reads (`vehicleSettings.cpp`), and why: what a form leaves
 * out of a kind's fields, as the reference's details panel hides a property its edit condition
 * closes. A kind given one of its own refuses it by name (`RangeError` from `vehicle.*`), never made
 * with the option silently dropped.
 */
export const VEHICLE_UNREAD_OPTIONS: {
  readonly [K in keyof VehicleSpecs]-?: VehicleUnreadOptions
} = Object.freeze({
  car: Object.freeze({
    trackTurn: 'it has no tracks',
    maxLean: 'it does not lean',
  }),
  motorcycle: Object.freeze({
    drive: 'its rear wheel drives',
    trackTurn: 'it has no tracks',
    antiRoll: 'its two wheels are in line, on no shared axle',
  }),
  tracked: Object.freeze({
    clutch: 'its engine drives its tracks',
    drive: 'the rearmost wheel of each track drives',
    turnRadius: 'it has no steered wheels, it steers by its tracks',
    maxSteerAngle: 'it has no steered wheels, it steers by its tracks',
    antiRoll: 'its wheels carry no anti-roll bars',
    maxLean: 'it does not lean',
  }),
})
