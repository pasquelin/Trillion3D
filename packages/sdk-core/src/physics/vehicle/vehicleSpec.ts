import { DEG2RAD, TAU } from '../../../../math/src/constants.ts'
import { minOf } from '../../../../math/src/sequence/lists.ts'
import {
  VEHICLE_MODULE_OWN,
  type VehicleChassisSpec,
  type VehicleDrivelineSpec,
  type VehicleDrivingSpec,
  type VehicleLeanSpec,
  type VehicleTrackSpec,
} from './vehicleSpecParts.ts'
import type { VehicleWheelsSpec, WheelSpec } from './vehicleWheelSpec.ts'
import type { VehicleMarksOptions } from '../../modules/marks/ring/engine.ts'
/*
 * THE VEHICLES A BODY STARTS AS: three machines of real classes — a sports car, a street
 * motorcycle, a battle tank —, every number read from a production machine of its class or
 * declared as a game's choice, never tuned on a scene. The engine's torque is given per kilogram
 * of the body and the brakes' from its weight, so a body of any mass drives as the machine does.
 * The tyre slip curves and the wheels' inertia are the physics module's defaults. A game that knows
 * its engine in N·m gives `maxTorque` instead, the same at any mass; the wheels' radius and width
 * are read from their bounds unless `wheelRadius` and `wheelWidth` give them.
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
 *   below the least rev-up inertia, 0.01 kg·m²: the module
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
 * - CLUTCH: a road vehicle's clutch, engaged, does not slip: its friction holds the engine to the
 *   wheels up to its torque capacity, 1.2 to 1.5 times the engine's peak torque (its torque
 *   reserve, so a worn lining still holds), 1.3 here (`vehicleDrive.cpp` CLUTCH_RESERVE); past it,
 *   and as it grips after a shift — the module's friction rising over `clutchReleaseTime`, a manual
 *   gearbox's as its pedal lets it —, it slips handing its capacity. The module's clutch is
 *   viscous, its torque its strength times its slip: `clutch` is that strength engaged, stiff
 *   enough that it slips some 2 rpm at the engine's peak torque — 2,000 N·m·s for the car's 475
 *   N·m (0.24 rad/s), 500 for the motorcycle's 84 (0.17 rad/s) — and no stiffer: the module solves
 *   the engine and the driven wheels together in single precision, and the stiffness of that
 *   system, 1 + strength · Δt · (1 / Ie + R² F / Iw) — `R` a driven wheel's gearing, `F` its share
 *   of the clutch's torque —, some 1,600 in the car's first gear at 1/60 s, keeps a step's rounding
 *   under a tenth of a rad/s. At the module's own 10 and 2, the car's clutch slipped some 500 rpm
 *   in gear at full throttle, its engine never turning with its wheels, and let go it pushed the
 *   car on for some 80 ms. A tracked hull has none: the tracked controller couples its engine to
 *   the tracks without reading one.
 * - LAUNCH: an automatic gearbox launches as a torque converter does, its engine near the bottom
 *   of its torque band — a V8's converter stalls at some 2,000 to 2,500 rpm, and a driver
 *   launching a manual holds 2,500 to 3,500 as his clutch slips —: the engine speed where its
 *   full-throttle curve first reaches 90 % of its peak, its idle at least and its `shiftDownRPM` at
 *   most, so that a launch never shifts: the car's 2,330 rpm, the motorcycle's 5,250 (a rider's
 *   hard launch, 4,000 to 6,000). While the driven wheels turn below it at the clutch, the clutch
 *   slips handing what the tyres take (TRACTION LIMIT), no more than its capacity as it grips over
 *   `clutchReleaseTime`, and the engine, rising with what torque it has left, is held there; past
 *   it the clutch grips and the engine turns with the wheels. A launch is no shift: the module cuts
 *   an automatic's engine torque by its clutch's rising friction, as an engine control does through
 *   a shift, and the launch is handed it back (`vehicleDrive.cpp` tractionThrottle). Held at its
 *   idle and cut, the car's engine handed its wheels the friction's share of their take over the
 *   clutch's first 0.3 s, and its launch fell some 0.7 m/s short of its tyres' push in 1.5 s. A
 *   manual gearbox's clutch is its driver's.
 * - AN OPTION A KIND NEVER READS is refused on it (`VEHICLE_UNREAD_OPTIONS`), never silently dropped:
 *   a tracked vehicle's clutch, drive, steering, bars, lean, differentials and tyres; a
 *   motorcycle's drive, bars and tracks; a car's lean and tracks.
 * - THE REST is the physics module's own: its tyres' grip curves, its wheels' inertia and drag, its
 *   engine's drag, its differentials' limited slip, its track's drag, its wheels' axes, its lean
 *   controller's integral and smoothing; the cylinder cast a car's and a motorcycle's wheels find
 *   their ground with, a ray a tracked vehicle's (as before them).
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
 *   nothing, and a motorcycle steered at once falls. At speed a car's lock is its grip's (DRIVING).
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
 * - DRIVING, what the physics module's controller lacks for a vehicle to drive as a player
 *   expects (`vehicleDrive.cpp`). Without it a released car coasted on: the module's engine has no
 *   friction of its own but a damping of 0.2 of its spin a second, its automatic gearbox drops to
 *   neutral once the engine falls below `shiftDownRPM` with no throttle (3,250 rpm on the car, so
 *   at 44 km/h in first), and nothing else but the body's 0.01 a second of linear damping slowed
 *   it, and its wheels' own damping: let go below 44 km/h, the car lost some 1.5 % of its speed a
 *   second, and took near a minute to fall from 40 to 20 km/h.
 *   - ROLLING RESISTANCE 0.015 of the weight, a car tyre's on asphalt (0.010 to 0.015), every
 *     kind's: a track's own rollers are its `trackDamping`.
 *   - AIR DRAG, ½ ρ Cd A / m with ρ 1.225 kg/m³: the car's Cd 0.29 on 1.95 m², 0.57 m² over 1,470
 *     kg, 2.4e-4 per metre (a top speed past 300 km/h by the drag alone, its class's); the
 *     motorcycle and an upright rider, 0.45 m² over 319 kg, 8.6e-4; the tank's 8.5 m² over
 *     61.3 t, 8.5e-5.
 *   - ENGINE BRAKING 0.3 of the peak torque at the redline, none at idle, as the throttle closes: a
 *     petrol engine's friction and pumping with its throttle shut, the most at high revs. With the
 *     module's damping of the engine's spin (`engineDamping`), the car's engine resists with 100
 *     N·m at 3,200 rpm, 143 at 4,400 and 200 at the redline: a mean effective pressure of 2.2, 3.2
 *     and 4.4 bar on its 5.7 litres (`T = p V / 4π`; its 475 N·m peak is 10.5 bar), where a petrol
 *     engine's friction and closed-throttle pumping measure some 2 to 3 bar at 3,000 rpm, 3 to 3.5
 *     at 4,500 and 4 to 4.5 at 6,000. A car's or a motorcycle's engine damping falls with the
 *     throttle as its engine braking does, its torque cut through an automatic's shift aside (the
 *     module's, by its clutch's friction: the engine slows by its friction meanwhile): its torque
 *     curve is its engine's at the flywheel, a dyno's, its own friction already taken from it.
 *     Left on at full throttle, the damping took
 *     44 N·m of the car's 475 at 4,400 rpm and 15 of the motorcycle's 79 at its 8,550 rpm shift
 *     up, a fifth of it. The turbine's 0.1: a free power turbine brakes its tracks little.
 *   - COASTING: an automatic gearbox, both pedals released, shifts down only below twice its idle
 *     (an automatic's coasting shifts, 1,000 to 1,500 rpm on the car), so it holds its gear and the
 *     engine brakes, then lets go in neutral; the module's own `shiftDownRPM` stays the one it
 *     shifts down at under a pedal. Once in neutral, released, it comes to rest at 1 m/s², a game's
 *     choice, declared: rolled free, the car would take some 25 s to stop from 20 km/h, where a
 *     player lifting off expects it to come to rest. By these numbers, worked by hand, the car let
 *     go at 90 km/h in second, its clutch holding the engine to the wheels at 4,400 rpm, slows at
 *     about 1.9 m/s² — its engine's 143 N·m through the gear, 2,650 N at the road, its wheels'
 *     damping 165 N, the tyres' rolling 216 N and the air 220 N, over its 1,470 kg and the 195 kg
 *     its engine's and its wheels' inertia weigh at the road —, 1.1 at 55 km/h, and stands within
 *     some 25 s (`vehicleHandling.test.ts`): a road car lifting off in a low gear slows at 1 to 2.5
 *     m/s².
 *   - PEDALS take 0.2 s from released to pressed and let go in 0.1 s, a foot's, so that a key, all
 *     or nothing, presses them as a foot would: a tap presses them part way, a held key never
 *     jolts the drive in one step. A gamepad's analog pedals pass through the same, a foot faster
 *     than it never asks.
 *   - THE WHEEL goes back from lock to centre in 0.15 s, faster than it turns in (`steerTime`):
 *     the self-aligning pull of a road wheel let go.
 *   - STEER GRIP 0.8, a car's: past 2 m/s and fully from 5 m/s, its steered wheels point where
 *     their axle goes, turned into it by `steerGrip²` of the slip angle of their lateral grip's
 *     peak (3° by default), at most their lock. The friction a tyre meets is the root of its own
 *     by the ground's, so on the default curve, rising straight to its peak, full steering asks
 *     0.8 of the front tyres' grip on any ground, at any speed: its lock at walking pace, a few
 *     degrees past where the car goes at speed, its turn calmer as the car goes faster (the same
 *     grip, a yaw rate falling with the speed), and the wheel let go points them where the car
 *     goes, against a slide. The front tyres never go past their peak into a slide, and the
 *     rear's, at the lateral grip's least past its peak (1 by default, √(1 / 1.2) = 0.91 of its
 *     peak), still hold the 0.8 the front ones ask: no spin. At full lock at any speed, the car
 *     slid off its front tyres, or spun.
 *   - TRACTION LIMIT 0.8 a car's, 0.9 a motorcycle's: the throttle asks the engine for no more than
 *     that share of what each driven tyre grips at its peak — the top of its curve along itself on
 *     the ground it touches, times the weight the last step left on it —, by the share of the
 *     torque its differential hands it, through the gear; with what spins up the wheels and the
 *     engine as the vehicle gathers speed, and what their damping takes back at the speed they
 *     turn. At full throttle, all a key gives, the car's 475 N·m through first gear pushed its rear
 *     tyres with 11 kN where they grip some 9: they spun, and the module, which shifts up only
 *     while no driven wheel spins, held first gear to the redline. Held to the friction a tyre met
 *     at the last step instead of its peak, a launch found none and a spinning tyre more: the rear
 *     wheels spun one after the other. Slipping, the clutch hands the wheels no more than the same
 *     torque, their part of it (CLUTCH): at a launch the engine idles faster than the wheels turn at the
 *     clutch, and it slips handing them what their tyres take, as a driver's foot lets it, the gap
 *     as the module solves it at the step's end (`vehicleDrive.cpp` clutchStrengthOf). An engine
 *     off its wheels at the clutch — ahead of them after a shift up, behind after a shift down — is
 *     handed less, or more, so that it lands on them by the time its clutch grips, over what is
 *     left of `clutchReleaseTime`, at once once it grips, as an automatic gearbox's engine control
 *     cuts its torque through a shift and its inertia phase ends as its clutch locks; at a launch
 *     it is held at its launch speed (LAUNCH). Spun up at the wheels' pace, the gap a shift left
 *     stayed open, the clutch slipping on through the gear; brought down at a rate of its gap over
 *     `clutchReleaseTime`, it never closed, some 35 rpm at 90 km/h.
 *     0.8 and not 0.9: the weight the last step left on each spring rocks at a launch, and at 0.9 a
 *     rear tyre still spun for a step at a time under 4 m/s (12 steps in the first 4 s of the car
 *     at full throttle, none at 0.8, 14.5 m/s reached against 16.1); the motorcycle's one driven
 *     tyre, handed no torque from another, never spun at 0.9. As a traction control closes its
 *     loop, a tyre whose rim ran past the ground under it at the last step by more than twice the
 *     slip its curve's peak ends at (0.12 of the ground's speed on the default curve, a walking
 *     pace's at least) is handed less, by that slip over its own, until it grips again. Off the
 *     ground the throttle is free, nothing to grip.
 *   - ANTI-LOCK 0.04, a car's and a motorcycle's: past a walking pace (1 m/s, the ground's under
 *     each wheel), each braked wheel is handed at each step the brake that brings its spin, within
 *     the step, to the ground's under it short by the slip it holds — past the slip its curve's
 *     peak ends at by 0.04: 0.10 on the default curve, where it grips 95 % of its peak, 97 % of it
 *     met on stone (the friction met is the root of the tyre's by the ground's), as an anti-lock
 *     system holds a tyre at 10 to 20 % slip —: what its tyre grips at that slip, on its ground
 *     under the weight the last step left on it, at its radius, and the spin to take off past it;
 *     never more than the pedal's. A wheel left past that slip is braked less at the next step,
 *     one short of it more. The anti-lock brakes the wheel itself, the physics module handed none
 *     of its foot brake (`vehicleDrive.cpp` takeBrakes, antiLockWheels): within the step, once the
 *     module has turned its wheels — damped, a driven one brought toward its engine by the clutch,
 *     which ties it there in gear, so that a brake read before it braked a driven wheel as if free
 *     —, and before its tyres meet the ground, read on the spin they turn at there. A brake past the
 *     spin's worth the module stops a wheel with outright, whatever its tyre gives back in the same
 *     step: below some 7 m/s (where the tyre's peak grip by its radius over its inertia, times the
 *     step, passes its spin: the kit's car on stone, 1/60 s steps) a wheel braked at its tyre's grip
 *     locked within the step and stayed locked. The anti-lock's, leaving its tyre no more than it
 *     grips at the step, sets its spin past rest by the brake's impulse past it, and the tyre turns
 *     it on within the step, as the module does a wheel its brake only slows. So no braked wheel
 *     locks past a walking pace: its tyre grips near its peak, and the vehicle steers as it stops,
 *     down to a walk. Without it, brakes that lock a wheel at a friction of 1 under
 *     its share of the weight at rest (BRAKES) lock it once its tyre grips less — a rear one
 *     lightened as the car pitches forward, a driven one once its clutch lets go of it (held, it
 *     ties the wheel to the engine, which the module never lets fall below its idle) —, and the
 *     front ones, loaded, only under stronger brakes; a locked tyre slides at its curve's least,
 *     against its slide (`vehicles.cpp` slideGrip): on stone (0.7) the default tyre slides at 0.84
 *     where its peak holds 0.92, and steers nothing. At a walking pace and below the whole brake:
 *     a stopped vehicle stays held on its brakes. The handbrake is never eased, nor the foot brake
 *     of a wheel it holds while it is pulled: it locks the rear wheels on purpose, for a slide.
 *     Pulled on a driven wheel with the throttle let go, it opens an automatic gearbox's clutch, as
 *     a driver's foot does for a handbrake turn: held, the module's clutch ties the wheel to the
 *     engine, which it never lets fall below its idle, so the handbrake slows the engine with it
 *     and locks nothing until the gearbox lets go in neutral — the car's rear wheels braked from
 *     20 m/s still turned at 24 rad/s 0.3 s later.
 */

/** What a vehicle is made of: its engine, gearbox, suspension, steering and brakes, every
 *  default a real machine's (`VEHICLE_SPECS`) or the physics module's own. Every field is set live
 *  by `vehicle.set` — the engine keeps turning, the gear and the wheels' spin are kept — but those
 *  whose comment says the vehicle is made again. */
export interface VehicleSpec
  extends
    VehicleWheelsSpec,
    VehicleChassisSpec,
    VehicleDrivelineSpec,
    VehicleDrivingSpec,
    VehicleLeanSpec,
    VehicleTrackSpec {
  /** Engine peak torque per kilogram of the body, N·m/kg. */ torquePerKg: number
  /** The engine's idle, rpm. @unit revolutionsPerMinute */ idleRPM: number
  /** The engine's redline, rpm. @unit revolutionsPerMinute */ maxRPM: number
  /** Up to 16 points `[rpm / maxRPM, torque / peak]`, rpm fractions rising. */
  torqueCurve: readonly (readonly [number, number])[]
  /** Up to 16 forward gear ratios, first gear first. */ gears: readonly number[]
  /** The reverse gear's ratio; refused beside `reverseGears`. */ reverse: number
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
  /** Clutch torque per rad/s of slip once engaged, N·m·s: it slips by the torque it hands over
   *  this, up to its capacity, 1.3 times the engine's peak torque, past which it slips handing
   *  that (CLUTCH); cars and motorcycles only, refused on a tracked vehicle: its engine drives its
   *  tracks without a clutch (the tracked controller). */
  clutch: number
  /** Each anti-roll bar's stiffness over its axle's spring stiffness; 0 is none. Cars only,
   *  refused on a motorcycle (its two wheels share no axle) and a tracked vehicle (its wheels
   *  carry no bars). */
  antiRoll: number
  /** The full-lock turning radius, m; refused on a tracked vehicle, which steers by its
   *  tracks, and beside `maxSteerAngle`, which gives the lock directly. @defaultValue 5.5
   *  @unit metres */
  turnRadius: number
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
  /** Engine peak torque, N·m, whatever the body's mass, in place of
   *  `torquePerKg`, which may not be given beside it; 0 is no drive, as `torquePerKg: 0`; `null`
   *  takes `torquePerKg` times the body's mass. @defaultValue null @unit newtonMetres */
  maxTorque: number | null
  /** What each wheel overrides of the vehicle's, in the order of `wheels`: `wheelSpecs[i].grip`
   *  is wheel `i`'s grip. As many as the wheels at most. @defaultValue [] */
  wheelSpecs: readonly WheelSpec[]
  /** What its tyres mark the ground with (the tyre marks), set live. */ marks?: VehicleMarksOptions
}

/** The shift points of a gearbox (see SHIFTS). */
function shifts(peakPowerRPM: number, maxRPM: number, gears: readonly number[]) {
  const up = Math.min(peakPowerRPM, 0.9 * maxRPM)
  const step = minOf(gears.slice(1).map((ratio, i) => ratio / gears[i]))
  return { shiftUpRPM: up, shiftDownRPM: up * step * 0.9 }
}

const COMMON = {
  ...VEHICLE_MODULE_OWN,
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
  leanFrequency: 12.5 / TAU,
  leanDamping: 1.25,
  leanStiffness: null,
  leanDampingRate: null,
  trackGrip: 1,
  trackSlide: 0.5,
  clutch: 2000,
  maxTorque: null,
  wheelRadius: null,
  wheelWidth: null,
  rollingResistance: 0.015,
  engineBraking: 0.3,
  coastBrake: 1,
  pedalTime: 0.2,
  centreTime: 0.15,
  steerGrip: 0.8,
  tractionLimit: 0.8,
  antiLock: 0.04,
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
    airDrag: 2.4e-4,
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
    clutch: 500,
    // One driven tyre, no differential to hand its torque on: it never spun at 0.9
    // (TRACTION LIMIT).
    tractionLimit: 0.9,
    wheelCastRounding: 1,
    suspensionFrequency: 2,
    suspensionTravel: 0.13,
    airDrag: 8.6e-4,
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
    wheelCast: 'ray',
    suspensionFrequency: 1,
    suspensionTravel: 0.3,
    airDrag: 8.5e-5,
    engineBraking: 0.1,
  }),
})
