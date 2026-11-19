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
import { isRecord } from '../../contracts/nameMatch.ts'
import {
  GRIP_POINTS,
  MAX_ANTI_ROLL_BARS,
  MAX_DIFFERENTIALS,
  MAX_GEARS,
  TORQUE_POINTS,
} from './vehicleLayout.ts'
/*
 * The vehicles a body starts as: three machines of real classes — a sports car, a street
 * motorcycle, a battle tank —, every number read from a production machine of its class or
 * declared as a game's choice, never tuned on a scene. The engine's torque is given per kilogram
 * of the body and the brakes' from its weight, so a body of any mass drives as the machine does.
 * The tyre slip curves are the physics module's defaults, the wheels' inertia a road wheel's
 * (WHEELS). A game that knows its engine in N·m gives `maxTorque` instead, the same at any mass;
 * the wheels' radius and width are read from their bounds unless `wheelRadius` and `wheelWidth`
 * give them.
 *
 * - CAR, a front-engined two-seat sports car, rear-wheel drive: a 5.7-litre V8 of 475 N·m peak
 *   at 4,400 rpm of a 6,000 rpm redline, peak power at 5,600 rpm, idling at 700 rpm; 1,470 kg at
 *   the kerb, so 0.32 N·m per kilogram. Its torque stays within 80 % of the peak from idle to the
 *   redline (the engine's dyno curve). A six-speed manual gearbox: 2.66, 1.78, 1.30, 1.00, 0.74,
 *   0.50, reverse 2.90, final drive 3.42.
 * - MOTORCYCLE, a 900 cm³ four-cylinder street motorcycle: 84 N·m
 *   at 7,000 rpm of a 9,500 rpm redline, peak power at 9,000, idling at 1,100; 239 kg dry and a
 *   rider of 80 kg, so 0.26 N·m per kilogram. Six-speed ratios, primary and
 *   final drive (1.93 × 40 / 16), read from the bike's gear table.
 * - TRACKED, a main battle tank of 61.3 t driven by a 1,500 hp gas turbine: 5,090 N·m, so 0.083
 *   N·m per kilogram; a free turbine's torque is highest at stall and about halves by its rated
 *   speed. Four forward gears and the track's final drive of 6, estimated
 *   from that tank.
 * - ENGINE inertia, 5e-4 kg·m² per N·m of peak torque (`vehicleTune.cpp`
 *   ENGINE_INERTIA_PER_TORQUE): an engine's rotating mass grows with its size, as its torque does.
 *   The car's 475 N·m turn with 0.24 kg·m², a V8's crank, rods, flywheel and clutch (0.2 to 0.3);
 *   the motorcycle's 84 with 0.042, a four's crank, clutch and primary drive brought to the crank
 *   (0.02 to 0.05); the turbine's 5,090 with 2.5. The physics module's own, 0.5 kg·m² for 500 N·m,
 *   doubled them: in first gear the car's engine weighed 361 kg at the road, 181 now. It is never
 *   below the least rev-up inertia, 0.01 kg·m²: the module divides each step by it, and an engine of
 *   no torque (`maxTorque: 0`) still turns, idling.
 * - SHIFTS: an automatic gearbox at full throttle shifts up at the engine's peak power — the car's
 *   5,600 rpm, the motorcycle's 9,000 —, or at 90 % of the redline when the power peaks at it (the
 *   turbine), since the governor stops the engine there; and down below the speed the largest ratio
 *   step lands at, less a tenth, so a shift never hunts back. The module shifts up only while no
 *   driven wheel spins. Shifting up short of its peak power, at 90 % of a redline past it, the car
 *   left first gear at 5,400 rpm, where its engine still gained power.
 * - SHIFT TIMES, the physics module's own (its `VehicleTransmissionSettings`): a shift takes
 *   0.5 s, the clutch then takes 0.3 s to grip and 0.5 s pass before the next shift. The module's
 *   own default gearbox is five gears, 2.66 to 0.74; the car's sixth, 0.50, is kept on purpose
 *   (a game wanting five gives `gears`). The module has no final-drive ratio on its gearbox: it
 *   is the differentials' (`finalDrive`).
 * - REDLINE: at its redline an engine's limiter cuts its fuel, so that in a gear a vehicle tops
 *   out at the speed the gear turns its redline at: its torque is cut to what brings it there, its
 *   clutch engaged with the driven wheels it turns with, slipping with what the clutch hands
 *   (`vehicleDrive.cpp` stepDrivetrain, slippingStep). The physics module has no limiter: it held
 *   an engine turned past its redline back at it, and the wheels kept the torque that spun it — at
 *   one gear's top the car's wheels ran 8.7 % past the speed half its redline turns them at.
 *   Turned past its redline by its wheels, a manual gearbox shifted down early, an engine turns
 *   there, its fuel cut: held at its redline, it lost the angular momentum the wheels handed it.
 * - CLUTCH: a road vehicle's clutch is a friction clutch: engaged, it holds the engine to the
 *   wheels up to its torque capacity, 1.2 to 1.5 times the engine's peak torque (its torque
 *   reserve, so a worn lining still holds), 1.3 here (`vehicleDrive.cpp` CLUTCH_RESERVE); past it,
 *   and as it grips after a shift — its friction rising over `clutchReleaseTime`, a manual
 *   gearbox's as its pedal lets it —, it slips handing its capacity. It is solved with the tyres,
 *   in the physics module's own step: the vehicle's controller is the module's, but for its engine,
 *   clutch and brakes, applied once before the tyres meet the ground as the module orders them
 *   (`vehicleDrive.cpp` stepDrivetrain), and its tyre solve (`solveTyres`). Engaged, the engine and
 *   the driven wheels turn as one body, the engine at `Σ gᵢ·ωᵢ` — `gᵢ` each wheel's gearing, the
 *   gear's ratio by its differential's and by its share of the torque, an ideal differential's —,
 *   of inertia `M = diag(Iw) + Ie·g·gᵀ`: the driven tyres' pushes are solved together through `M`,
 *   the engine's inertia in it, inverted in closed form (`diag(1/Iw) − κ·u·uᵀ`), and through the
 *   body each push moves under the others, at each of the module's velocity steps — one after the
 *   other, as the module solves every contact, a 4×2 truck's in first left 84 % of the engine's
 *   pull on one tyre, which spun; through `M` alone, the engine's inertia weighing the truck's
 *   driven wheels at 27 t at the road, more than the truck, each step passed the ground by 1.5
 *   times what it closed —, and the engine's
 *   torque, the driven wheels' brakes and drag turn them all through it. Within a step it carries
 *   its capacity at most, the tyres' pull on the engine through it among it: past it, it lets go
 *   for the rest of the step. It lets go once what it carried over a step, read on the engine,
 *   passes its capacity, or the wheels fall below the engine's idle — at its capacity the way it
 *   carried past it, else by its slip, none as it parts. Slipping, the engine turns apart, the
 *   clutch handing it and the wheels, by
 *   their gearing, `clutch` — its stiffness, the torque per rad/s of slip — by the slip, up to its
 *   capacity and no more than the tyres take: 2,000 N·m·s for the car, at its capacity past some
 *   3 rpm of slip, 500 for the motorcycle, past 2. It engages once its slip turned the other way
 *   over a step, or once what it hands would close it within one, the engine and the wheels meeting
 *   with their angular momentum kept. Read before the module's step, the wheels' spin at its end
 *   was predicted, each tyre holding or sliding as the clutch's torque asked: what the module's
 *   coupled solve did to a sliding tyre was missed, and floored in first free of its tyres the
 *   engine ran 18 to 34 rpm off its wheels. The module's own clutch, viscous, reckoned the ground's
 *   last impulse a torque outside a wheel free of the body, and passed 0.082 of the engine's torque
 *   in first and 0.917 of its own last a step: floored, the car's engine ran some 250 rpm ahead of
 *   its wheels, and let go its clutch opened for a step. A tracked hull has none: the module's
 *   tracked controller turns its engine with its tracks (ENGINE BRAKING).
 * - LIMITED SLIP: a limited slip differential is an open one whose two outputs a friction holds
 *   together (`vehicleDrive.cpp` readSplit): it holds them up to what the module's own law moves
 *   from the faster to the slower — `α` of the faster's share of the torque the clutch carries,
 *   `α` rising from 0 at one speed to 1 at `limitedSlip` times the slower's speed —, between an
 *   axle's wheels and between each differential's input the centre takes torque from and each
 *   one's it hands it to, as the module's law shares it (`centreLimitedSlip`), solved with the
 *   tyres. A friction opposes the outputs' slip whichever way the torque goes: the module's own
 *   law, a split of the torque, handed an engine braking through the slower more of it, driving
 *   the outputs further apart.
 * - LAUNCH: an automatic gearbox launches as a torque converter does, its engine near the bottom
 *   of its torque band — a V8's converter stalls at some 2,000 to 2,500 rpm, and a driver
 *   launching a manual holds 2,500 to 3,500 as his clutch slips —: the engine speed where its
 *   full-throttle curve first reaches 90 % of its peak, its idle at least and its `shiftDownRPM` at
 *   most, so that a launch never shifts: the car's 2,330 rpm, the motorcycle's 5,250 (a rider's
 *   hard launch, 4,000 to 6,000). While the driven wheels turn below it at the clutch, the clutch
 *   slips handing what the tyres take (TRACTION LIMIT), no more than its capacity as it grips over
 *   `clutchReleaseTime`, and the engine, rising with what torque it has left, is held there
 *   (`vehicleDrive.cpp` clutchTorque); past it the clutch grips and the engine turns with the
 *   wheels. So while the engine drives them: turning it, coasting, they hold it to them down to its
 *   idle, the clutch gripping, as a converter's turbine turns its engine (COASTING,
 *   `vehicleDrive.cpp` floorOf) — held at its launch speed whichever way, the car's clutch never
 *   gripped below it, and coasting in first after a shift down its engine ran 57 rpm off its
 *   wheels. Through a
 *   shift an automatic's engine torque is cut by its clutch's rising friction, as an engine
 *   control cuts its fuel (`vehicleDrive.cpp` passedShare); a launch is no shift and is never cut.
 *   Held at its idle and cut, the car's engine handed its wheels the friction's share of their take
 *   over the clutch's first 0.3 s, and its launch fell some 0.7 m/s short of its tyres' push in
 *   1.5 s. A manual gearbox's clutch is its driver's: pulling away, its driven wheels below the
 *   engine's idle at the clutch, the module's idle holds the engine there and the clutch slips
 *   handing what the engine drives, up to what its pedal lets it and the tyres take, until the
 *   wheels reach the idle and it grips (`vehicleDrive.cpp` tractionTorque) — in second slower than
 *   in first. Brought onto its wheels below its idle, its throttle was shut: from rest in gear the
 *   car never moved.
 * - An option a kind never reads is refused on it (`VEHICLE_UNREAD_OPTIONS`), never silently dropped:
 *   a tracked vehicle's clutch, drive, steering, bars, lean, differentials and tyres; a
 *   motorcycle's drive, bars and tracks; a car's lean and tracks.
 * - WHEELS: a car's wheel and tyre turn with 0.9 kg·m², the physics module's own and a 17 to 18-inch
 *   road wheel's (its tyre 0.7 to 0.9 at its tread, its rim 0.2 to 0.3); a motorcycle's with 0.6,
 *   its front 17-inch wheel's some 0.5 and its wider rear one's 0.7. Their drag, 0.04 of their spin
 *   a second, is their bearings', seals' and brake pads' rubbing, 1 to 3 N·m: 2.7 N·m on the car's
 *   at 90 km/h. The module's own 0.2 took 165 N off the car at 90 km/h, beside its rolling
 *   resistance, which already holds what its tyres lose.
 * - THE REST is the physics module's own: its tyres' grip curves, its differentials' limited slip,
 *   its track's drag, its wheels' axes, its lean controller's integral and smoothing, a tracked
 *   vehicle's engine drag; the cylinder cast a car's and a motorcycle's wheels find their ground
 *   with, a ray a tracked vehicle's (as before them).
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
 *   - ROLLING RESISTANCE, a share of the weight: 0.010 a car's, a modern road tyre's on asphalt
 *     (0.008 to 0.012 by its rolling resistance label); 0.015 a motorcycle's, its rounder carcass
 *     flexing more (0.012 to 0.02); 0.015 a tracked vehicle's, its road wheels on its track and the
 *     track's pins, beside its `trackDamping`, which grows with its speed: 0.04 at 36 km/h together,
 *     a track's internal and road resistance on firm ground. The body keeps none of its own linear
 *     damping while it is a vehicle (`vehicleTune.cpp` tuneConstraint): its 0.01 of the speed a
 *     second took 370 N off the car at 90 km/h, more than the air.
 *   - AIR DRAG, ½ ρ Cd A / m with ρ 1.2 kg/m³, air at sea level and 20 °C (`dragOf`): the car's Cd
 *     0.29 on 1.95 m² over 1,470 kg, 2.3e-4 per metre (its 257 kW meet the drag past 300 km/h, its
 *     class's, its driveline's losses aside); the motorcycle and its upright rider, a drag area of
 *     0.5 m² (Cd 0.6 to 0.7 on 0.7 to 0.8 m²) over 319 kg, 9.4e-4, which its 73 kW at 9,000 rpm
 *     hold at some 220 km/h, a street four's; the tank's 8.5 m² (Cd 0.9 on its 9.4 m² front) over
 *     61.3 t, 8.3e-5.
 *   - ENGINE BRAKING, its throttle closed: a petrol engine's friction and pumping, an affine law of
 *     its speed (`vehicleDrive.cpp` closedBraking), `engineBraking` of its peak torque at its
 *     redline and 0.22 of that at no speed. A mean effective pressure `p` brakes an engine of `V`
 *     litres with `p V / 4π`; its friction and closed-throttle pumping measure some 1.5 to 2 bar at
 *     1,500 rpm, 2 to 3 at 3,000, 3 to 3.5 at 4,500 and 4 to 4.5 at 6,000 (the motored engine's
 *     friction, about 1 bar and 0.15 bar a thousand rpm and its square's 0.05, and 0.6 to 0.9 of
 *     closed-throttle pumping): 0.92 bar at no speed and 4.2 at the redline, straight between. The
 *     car's 0.4 of its 475 N·m (10.5 bar on its 5.7 litres) resists with 79 N·m at 1,500 rpm (1.7
 *     bar), 116 at 3,000 (2.6), 151 at 4,400 (3.3) and 190 at 6,000 (4.2). The motorcycle's 0.36 of
 *     its 84 N·m (11.7 bar on 0.9 litres), 4.2 bar at its redline too: a road engine's redline lies
 *     near the same mean piston speed, some 18 to 20 m/s, which sets its friction. The turbine's
 *     0.1: a free power turbine brakes its tracks little. At its idle, its governor holds the
 *     engine there (the module's idle). A car's or a motorcycle's engine has no damping of its own
 *     (`engineDamping` 0): the law is all its friction, and its torque curve its engine's at the
 *     flywheel, a dyno's, its friction already taken from it. The braking, and a damping a page
 *     gives, fall as the engine drives: its throttle open, and its torque not cut through an
 *     automatic's shift (LAUNCH), so that cut through a shift a car's or a motorcycle's engine
 *     slows by its friction onto its wheels' speed in the next gear: it ends the step where its
 *     torque, its losses and its clutch leave it (`vehicleDrive.cpp` stepDrivetrain), and the
 *     module's gearbox, handed its speed at the step's end, shifts up only while the engine does
 *     not slow over the step — its clutch engaged, the step's end the tyres' solve, read at the
 *     next. Braked by the throttle alone, the engine cut through a shift ran on at its speed, and
 *     through a second's shift the gearbox shifted on through its gears; read a step late, its
 *     clutch slipping, the gearbox read the rise of the step before the shift and shifted on at its
 *     first step. The module's own damping, 0.2 of the spin a second, took 44 N·m of the car's 475
 *     at 4,400 rpm left on at full throttle, and braked nothing at idle. A tank's braking, in gear,
 *     is handed its tracks through the gear, slowing each track turning the gear's way, never past
 *     rest (`vehicleDrive.cpp` holdEngine): the module's tracked controller sets its engine's speed
 *     from its tracks in gear and damps it only out of gear, so damped alone its engine never
 *     braked in gear.
 *   - COASTING: an automatic gearbox, both pedals released, shifts down only below twice its idle
 *     (an automatic's coasting shifts, 1,000 to 1,500 rpm on the car), so it holds its gear and the
 *     engine brakes, then lets go in neutral; the module's own `shiftDownRPM` stays the one it
 *     shifts down at under a pedal. Each shift onto a larger ratio blips the engine up to its wheels
 *     by its own torque by the time its clutch grips — what is left of the shift, then of
 *     `clutchReleaseTime` (`vehicleDrive.cpp` gripTime) —, as an automatic's engine control does
 *     (`stepDrivetrain`), never pulled up by the clutch at the car's cost. Once in neutral,
 *     released, it comes to rest at 1 m/s², a game's choice, declared: rolled free, the car would take some 25
 *     s to stop from 20 km/h, where a player lifting off expects it to come to rest. By these
 *     numbers, worked by hand, the car let go at 90 km/h in second, its clutch holding the engine
 *     to the wheels at 4,400 rpm, slows at about 2.0 m/s² — its engine's 151 N·m through the gear,
 *     2,780 N at the road, its wheels' drag 33 N, the tyres' rolling 144 N and the air 212 N, over
 *     its 1,470 kg and the 114 kg its engine's and its wheels' inertia weigh at the road —, 1.4 at
 *     55 km/h, and stands within some 20 s (`vehicleHandling.test.ts`): a road car lifting off in a
 *     low gear slows at 1 to 2.5 m/s².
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
 *     torque, their part of it (CLUTCH): at a launch the engine idles faster than the wheels turn at
 *     the clutch, and it slips handing them what their tyres take, as a driver's foot lets it
 *     (`vehicleDrive.cpp` clutchTorque). An engine off its wheels at the clutch — ahead of them
 *     after a shift up, behind after a shift down — is handed less, or more, so that it lands on
 *     them by the time its clutch grips (`gripTime`: what is left of the shift, then of
 *     `clutchReleaseTime`), at once once it grips, as an automatic gearbox's engine control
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
 *     one short of it more. The anti-lock brakes the wheel itself, as the vehicle's controller
 *     applies every brake (`vehicleDrive.cpp` stepDrivetrain, antiLockAim): within the step, once
 *     its wheels have turned — damped by the module, a driven one handed the engine's torque —, and
 *     before its tyres meet the ground, read on the spin they turn at there; a driven wheel its
 *     clutch ties to its engine in gear braked through the drivetrain's inertia, the engine's in it
 *     (CLUTCH), so that the brakes on its driven wheels bring each to its aim together
 *     (`coupledStep`). A brake past the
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
 *     a driver's foot does for a handbrake turn: held, the clutch ties the wheel to the engine,
 *     which never falls below its idle, so the handbrake slows the engine with it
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
  /** Points `[rpm / maxRPM, torque / peak]`, rpm fractions rising: 1 to
   *  `VEHICLE_LIST_LIMITS.torqueCurve`. */
  torqueCurve: readonly (readonly [number, number])[]
  /** Forward gear ratios, first gear first: 1 to `VEHICLE_LIST_LIMITS.gears`. */
  gears: readonly number[]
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
  /** Clutch torque per rad/s of slip while it slips, N·m·s, up to its capacity, 1.3 times the
   *  engine's peak torque: it engages once what it hands would close its slip within a step, and
   *  lets go once it carries past its capacity (CLUTCH); cars and motorcycles only, refused on a
   *  tracked vehicle: its engine drives its tracks without a clutch (the tracked controller). */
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
   *  is wheel `i`'s grip. As many as the vehicle's `wheels` at most, a bound of each vehicle and
   *  so in no table (`VEHICLE_LIST_LIMITS`). @defaultValue [] */
  wheelSpecs: readonly WheelSpec[]
  /** What its tyres mark the ground with (the tyre marks), set live. */ marks?: VehicleMarksOptions
}

/** The shift points of a gearbox (see SHIFTS). */
function shifts(peakPowerRPM: number, maxRPM: number, gears: readonly number[]) {
  const up = peakPowerRPM < maxRPM ? peakPowerRPM : 0.9 * maxRPM
  const step = minOf(gears.slice(1).map((ratio, i) => ratio / gears[i]))
  return { shiftUpRPM: up, shiftDownRPM: up * step * 0.9 }
}

/** The density of air at sea level and 20 °C, kg/m³: what a road vehicle's coast-down is read at. */
const AIR = 1.2
/** The air's drag over a body of `mass` kg whose drag area — its drag coefficient by its frontal
 *  area — is `area` m², per metre (`airDrag`): half the air's density times that area over its
 *  mass. */
const dragOf = (area: number, mass: number) => (0.5 * AIR * area) / mass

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
  engineDamping: 0,
  wheelDamping: 0.04,
  rollingResistance: 0.01,
  engineBraking: 0.4,
  coastBrake: 1,
  pedalTime: 0.2,
  centreTime: 0.15,
  steerGrip: 0.8,
  tractionLimit: 0.8,
  antiLock: 0.04,
} as const

/** The most items each list of a `VehicleSpec` holds, by its name: the physics module's own,
 *  past which `vehicle.*` and `vehicle.set` refuse (`vehicleRefusals.ts`), shared with its words
 *  (`vehicleLayout.ts`: `TORQUE_POINTS`, `MAX_GEARS`, `GRIP_POINTS`, `MAX_DIFFERENTIALS`,
 *  `MAX_ANTI_ROLL_BARS`). `wheelSpecs` holds as many as the vehicle's wheels, no table's. */
export const VEHICLE_LIST_LIMITS = Object.freeze({
  torqueCurve: TORQUE_POINTS,
  gears: MAX_GEARS,
  reverseGears: MAX_GEARS,
  differentials: MAX_DIFFERENTIALS,
  antiRollBars: MAX_ANTI_ROLL_BARS,
  longitudinalGrip: GRIP_POINTS,
  lateralGrip: GRIP_POINTS,
} satisfies Partial<Record<keyof VehicleSpec, number>>)

/** @internal The machines' masses, kg, the body each per-kilogram number of `VEHICLE_SPECS` is read for —
 *  its engine's torque, its air drag —, and the mass a test gives a body to drive as the machine
 *  does: the car's 1,470 kg at the kerb (CAR), the motorcycle's 239 kg dry and its rider's 80
 *  (MOTORCYCLE), the tank's 61.3 t in combat order (TRACKED), each read from the production
 *  machine of its class. */
export const VEHICLE_MASSES: Readonly<Record<keyof VehicleSpecs, number>> = Object.freeze({
  car: 1470,
  motorcycle: 239 + 80,
  tracked: 61300,
})

/** The spec's fields that hold a list or an object, each a page may keep and change after a set. */
type HeldField = {
  [K in keyof VehicleSpec]-?: NonNullable<VehicleSpec[K]> extends object ? K : never
}[keyof VehicleSpec]

const isList = (value: unknown): value is ArrayLike<unknown> =>
  Array.isArray(value) || (ArrayBuffer.isView(value) && !(value instanceof DataView))
/** A list copied and frozen, a typed array as a list, each of its items by `item`; anything else
 *  as given, for `vehicle.set` to refuse. */
const listOf = (item: (value: unknown) => unknown) => (value: unknown) =>
  isList(value) ? Object.freeze(Array.from(value, (each) => item(each))) : value
/** A list of numbers copied and frozen (`listOf`). */
const numbers = listOf((each) => each)
const record = (value: unknown) => (isRecord(value) ? Object.freeze({ ...value }) : value)
/** A record over `own`, frozen: a field it is given without takes `own`'s; anything else as given,
 *  for `vehicle.set` to refuse. */
const over = (own: object) => (value: unknown) =>
  isRecord(value) ? Object.freeze({ ...own, ...value }) : value

/** The car's final drive (CAR). */
const CAR_FINAL_DRIVE = 3.42
/** What a differential is given without (`VehicleDifferential`'s `@defaultValue`s): the car's final
 *  drive, the physics module's even split, limited slip and whole share of the engine. */
const DIFFERENTIAL_OWN = Object.freeze({
  ratio: CAR_FINAL_DRIVE,
  split: 0.5,
  limitedSlip: VEHICLE_MODULE_OWN.limitedSlip,
  torqueShare: 1,
})
/** What an anti-roll bar is given without (`VehicleAntiRollBar`'s `@defaultValue`): the car's. */
const ANTI_ROLL_BAR_OWN = Object.freeze({ stiffness: 32600 })

/** How each `HeldField` is copied, by its known shape: a vector or gears as numbers, a curve as
 *  its points, a differential or a bar as a record of numbers over its defaults, a wheel's own
 *  spec as a spec, the marks as a record. */
const HELD: Readonly<Record<HeldField, (value: unknown) => unknown>> = {
  gears: numbers,
  reverseGears: numbers,
  sprockets: numbers,
  gravity: numbers,
  suspensionDirection: numbers,
  suspensionForcePoint: numbers,
  steeringAxis: numbers,
  torqueCurve: listOf(numbers),
  longitudinalGrip: listOf(numbers),
  lateralGrip: listOf(numbers),
  differentials: listOf(over(DIFFERENTIAL_OWN)),
  antiRollBars: listOf(over(ANTI_ROLL_BAR_OWN)),
  wheelSpecs: listOf((own) => (isRecord(own) ? frozenSpec(own as WheelSpec) : own)),
  marks: record,
}

/** `spec` copied by its known shape over `base`'s fields and frozen, one object, each of its lists
 *  and objects too (`HELD`): a spec the page cannot change under the vehicle once it was checked
 *  (`vehicle.set`), nor a machine of `VEHICLE_SPECS` every vehicle starts from. Its other fields
 *  are held as given: numbers and words, and anything the spec does not know, an object of the
 *  world a page passed along — never walked into, its parents and children a cycle. `base`, frozen
 *  already, is spread as it is. */
export function frozenSpec<
  T extends Partial<VehicleSpec>,
  B extends Partial<VehicleSpec> = Partial<VehicleSpec>,
>(spec: T, base: B = {} as B): Readonly<B & T> {
  const given: Partial<VehicleSpec> = base
  const held: Record<string, unknown> = { ...given }
  for (const name of Object.keys(spec)) {
    const value = (spec as Record<string, unknown>)[name]
    held[name] = Object.hasOwn(HELD, name) ? HELD[name as HeldField](value) : value
  }
  return Object.freeze(held) as Readonly<B & T>
}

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

/** The three machines a vehicle starts as, by kind, frozen whole. */
export const VEHICLE_SPECS: Readonly<VehicleSpecs> = Object.freeze({
  car: frozenSpec<VehicleSpec>({
    ...COMMON,
    torquePerKg: 475 / VEHICLE_MASSES.car,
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
    finalDrive: CAR_FINAL_DRIVE,
    ...shifts(5600, 6000, CAR_GEARS),
    suspensionFrequency: 1.5,
    suspensionTravel: 0.2,
    airDrag: dragOf(0.29 * 1.95, VEHICLE_MASSES.car),
  }),
  motorcycle: frozenSpec<VehicleSpec>({
    ...COMMON,
    torquePerKg: 84 / VEHICLE_MASSES.motorcycle,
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
    wheelInertia: 0.6,
    rollingResistance: 0.015,
    engineBraking: 0.36,
    suspensionFrequency: 2,
    suspensionTravel: 0.13,
    airDrag: dragOf(0.5, VEHICLE_MASSES.motorcycle),
  }),
  tracked: frozenSpec<VehicleSpec>({
    ...COMMON,
    torquePerKg: 5090 / VEHICLE_MASSES.tracked,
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
    airDrag: dragOf(8.5, VEHICLE_MASSES.tracked),
    engineDamping: VEHICLE_MODULE_OWN.engineDamping,
    rollingResistance: 0.015,
    engineBraking: 0.1,
  }),
})
