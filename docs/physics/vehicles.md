# Vehicles

Part of [Physics](../PHYSICS.md).

`vehicle.car | motorcycle | tracked(body, { wheels, ...spec })` puts a dynamic body on wheels with the
module's vehicle constraint; `world.physics.add(v)` / `remove(v)`.

- **Wheels**: meshes, children of body, placed at their centre resting on flat ground, axle along
  body x; radius, width from bounds, or every wheel's from `wheelRadius`, `wheelWidth` (m; both
  given, a wheel needs no geometry). Body faces −z; forward wheels steer. Removed, a vehicle puts
  its wheels back at rest; one the page destroyed is skipped, drawn or not, and a vehicle missing
  one is not made again (`vehicleWheelsGone.test.ts`).
- **Kinds.** Car: ≥3 wheels, `drive: 'front' | 'rear' | 'all'`, rear handbrake. Motorcycle: 2,
  rear-driven, leans. Tracked: ≥2 per side, steered by slowing one track.
- **Driving.** A vehicle is a `VehicleDriver`: `world.controls.vehicle = v` (keys,
  [Camera controllers](../sdk/canvas-camera-and-teardown/camera-controllers.md#camera-controllers)),
  `v.drive(input)`; a drive sent again unchanged wakes nothing. An automatic's brake pedal, held
  at a standstill, backs it up, and goes on backing it while held without the throttle; sliding
  back fast after a spin, the brake brakes it. Standing still with no throttle, its pedals let go
  — or its brake held, but by an automatic backing up on it —, a vehicle parks: its whole brakes
  hold it, its engine idles and it sleeps, on a slope too (`parkedVehicles.test.ts`, `vehicleAntiLock.test.ts`, `vehicleHandling.test.ts`).
  `v.speed` (m/s forward), `v.gear` (−1 reverse, 0 neutral), `v.rpm`, `v.throttle` (0–1, the
  share of its full-throttle torque the engine drove with over the step: the pedal as pressed, less
  an automatic's shift cut, the traction limit and the limiter, a shift's blip added; a tracked
  vehicle's its pedal), `v.mass` (kg, the body as the simulation weighs it: its `mass`, or its
  shape's by its density) (`vehicleStateWords.test.ts`), and
  `v.wheelStates[i]` of the last tick: `onGround`, `compression` (0 droop to 1 bump),
  `longitudinalSlip`, `lateralSlip` (rad; 0 on tracks), `angularVelocity` (rad/s), `contactPoint`,
  `contactBody` (the mesh, or `null`) (`vehicleTune.test.ts`), `contactNormal` (world; 0 off the
  ground), `load` (N, its spring's push), `slideAlong` (m/s, the rim's speed less the ground's:
  above 0 spinning, below 0 braked or locked; a track's sprocket's) and `slideAcross` (m/s, to the
  wheel's right) — both 0 off the ground and asleep, so a parked vehicle's last state slides
  nowhere —, and `groundMaterial` (the terrain material's rank, −1 on any other ground), what a
  tyre mark is drawn from (`vehicleTyreWords.test.ts`).
- **Live.** `v.set(partial)` refuses as `vehicle.*` does, then is sent once a tick in place
  (VEHICLE_TUNE: engine, gear and spin kept, no allocation in the module); a wheel's size, travel
  or axis of travel, or a sprocket, makes the vehicle again (new id, engine at idle). `v.grip = 0.7`
  is `v.set({ grip: 0.7 })` (`vehicleSet.test.ts`).
- **Specs.** Defaults `VEHICLE_SPECS` (`packages/sdk-core/src/physics/vehicle/vehicleSpec.ts`); every
  number an option (`torquePerKg`, torque curve, gears, suspension, turning radius, ...). Each
  list's most items, the module's own, are published by the list's name as `VEHICLE_LIST_LIMITS`
  (`trillion3d/llm`, for a tool writing a spec; the core never loads it)
  — the torque curve's and the gears' forward and reverse 16 (`TORQUE_POINTS`, `MAX_GEARS`), the
  differentials' and the bars' 8 (`MAX_DIFFERENTIALS`, `MAX_ANTI_ROLL_BARS`), each grip curve's 8
  (`GRIP_POINTS`), all of `vehicleLayout.ts` and `layout.h` —; `wheelSpecs` holds as many as the
  vehicle's wheels (`vehicleRefusals.test.ts`). The engine's peak is `torquePerKg` × body mass, or `maxTorque` in N·m whatever the mass (not both; `maxTorque: 0` is no drive, the very command of `torquePerKg: 0`: the
  car rests on its wheels, its engine idling, its inertia never below 0.01 kg·m²,
  and stays in neutral: Jolt holds an engine at its idle, which in gear would creep it)
  (`vehicleSizes.test.ts`). The steered wheels' lock is read from `turnRadius` and the wheelbase,
  or is `maxSteerAngle` in radians, in (0, π/2) (not both)
  (`vehicleWheels.test.ts`).
- **Gearbox.** Jolt's `VehicleTransmissionSettings`: `gears` (1 to 16 ratios), `reverse` (positive,
  the module negates it) or `reverseGears` (1 to 16), `finalDrive` (the differentials' ratio; Jolt's
  gearbox has none), `shiftUpRPM` / `shiftDownRPM`, `clutch`, and `switchTime` (0.5 s),
  `clutchReleaseTime` (0.3 s), `switchLatency` (0.5 s), Jolt's own defaults. The clutch is a
  friction clutch solved with the tyres: a car's and a motorcycle's controller is the module's
  own (`Car`, `Motorcycle`), Jolt's but for its engine, clutch and brakes, applied once before
  the tyres meet the ground in Jolt's order — each wheel's update, the clutch, the gearbox, the
  brakes (`vehicleDrive.cpp` stepDrivetrain, in place of `WheeledVehicleController::PostCollide`)
  —, and its tyre solve (`solveTyres`, in place of `SolveLongitudinalAndLateralConstraints`, the
  motorcycle's lean Jolt's own after it). Engaged, up to its capacity, 1.3 times the engine's
  peak torque, the engine and the driven wheels turn as one body: the engine at `Σ gᵢ·ωᵢ`, `gᵢ`
  the gear's ratio by the differential's and by the wheel's share of the torque open (an ideal
  differential's, its work in its work out), of inertia `M = diag(Iw) + Ie·g·gᵀ`, whose inverse
  is `diag(1/Iw) − κ·u·uᵀ`, `u = g/Iw`, `κ = Ie / (1 + Ie·Σ gᵢ²/Iwᵢ)`. The driven tyres' rows along
  are solved together at each velocity step, Jolt's tyre code else unchanged: the impulses that
  bring their rims to the ground's speed at once, `K·Δλ = ω·r − v`, `K` what each moves each rim
  against its ground by — the wheels turned through `M⁻¹`, and the body pushed, its mass and its
  inertia, from where Jolt applies each push to where each speed is read —, the tyre furthest past
  its grip, by its grip, held at it and the rest solved again (`solveDriven`,
  `vehicleAxles.test.ts`): held all at once, the car's rear tyres were held at their grip by its
  front ones spinning on ice, through the engine, its centre open (`vehicleGrip.test.ts`). Solved
  one after the other, the engine and the driven wheels came onto the ground by `(a/(1 + a))²` a
  step, `a = Ie·gᵢ²/Iwᵢ`, the rest left on the first driven wheel: 3.4 % after Jolt's 10 steps on
  the car in first, 84 % on a 4×2 truck's, one tyre spinning and its gearbox never shifting up.
  Solved together through `M⁻¹` alone, as Jolt's row reckons a wheel's inertia and not the body's,
  each step passed the ground by what the body moved: through first gear the engine's inertia
  weighs the truck's driven wheels at 27 t at the road, more than its 18 t, and each step passed
  the ground by 1.5 times what it closed, the rows swinging out to the tyres' grip; on the car, a
  clutch engaged in a step was left 7 % past its ground, let go on it, and its engine left behind
  its wheels. The engine's net torque and the driven wheels' brakes and drag turn them through
  `M⁻¹` before the solve; a brake that would stop a driven wheel, wheels below the
  engine's idle, or a clutch carrying past its capacity let it slip for the step — at its capacity
  the way it carried past it, else by its slip, none as it parts. Within the solve it carries its
  capacity over the step at most, what it carried as it engaged in it: past it, it lets go for the
  rest of the step, the tyres then turning the wheels alone (`partClutch`, `vehicleClutch.test.ts`).
  It lets go once what it carried over a step, read on the engine — its torque less its losses and
  what spun it —, passes its capacity. Slipping, the engine turns apart, and the clutch hands it and
  each driven wheel, by `gᵢ`, `clutch` — its stiffness, the torque per rad/s of slip, 2,000 for the
  car and 500 for the motorcycle — by the slip, up to its capacity, and no more than the tyres take;
  it engages once its slip turned the other way over a step, or once what it hands would close it
  within one, angular momentum kept. The engine's own speed is the module's, carried with the
  vehicle: Jolt's engine is handed it within its idle and its redline, for its curve and `v.rpm`,
  but a manual one shifted down early turns past its redline, its limiter cutting its fuel. A
  limited slip differential is an open one whose outputs a friction holds together, solved with the
  tyres (`readSplit`, `solveSlips`): up to what Jolt's law moves from the faster to the slower
  (`CalculateTorqueRatio`, its centre's between differentials), `α` of the faster's share of what
  the clutch carries, between an axle's wheels and between each differential's input the centre
  moves torque from and each one's it moves it to, by the share Jolt's law hands each; a friction
  opposes the slip whichever way the torque goes, where Jolt's split handed an engine braking
  through the slower more of it. Jolt's gearbox reads the engine at the step's end against its start
  (`rpm ≥ old`): slipping or open, as the clutch's step leaves it, the tyres never turning it;
  engaged, as the tyres' solve left it, read at the next step, a step later than Jolt's clutch's
  estimate. Read a step late slipping too, it read through a shift the rise of the step before it,
  and with no latency between shifts shifted on at the shift's first step. Read before Jolt's step,
  the wheels' spin at its end was predicted, each tyre
  holding or sliding as the clutch's torque asked (its last mechanism): what the coupled solve did
  to a sliding tyre was missed, and floored in first free of its tyres the engine ran 18 to 34 rpm
  off its wheels. Jolt's viscous clutch reckons the
  ground's last impulse a torque outside a wheel free of the body: it passed 0.082 of the engine's
  torque in the car's first gear and 0.917 of its own last a step, so floored in 0.2 s the engine
  ran 250 rpm ahead of its wheels, and let go it fell 100 rpm below them, pulled back at the car's
  cost. An automatic launches as a torque
  converter does (`vehicleSpec.ts` LAUNCH): while the driven wheels turn below the engine's
  launch speed at the clutch — where its curve first reaches 90 % of its peak, within its idle and
  `shiftDownRPM`: the car's 2,330 rpm, the motorcycle's 5,250 —, the clutch slips handing what the
  tyres take and the engine is held at that speed, its torque never cut as Jolt cuts it through a
  shift (`vehicleDrive.cpp` stepDrivetrain, clutchTorque); let go, it hands the wheels no more than the engine
  drives it with, the engine falling back by its own braking. That while the engine drives them:
  turning it, coasting, the wheels hold it to them down to its idle, the clutch gripping, as a
  converter's turbine turns its engine (`floorOf`); held at its launch speed whichever way, the
  car's clutch never gripped below it, and coasting in first after a shift down its engine ran
  57 rpm off its wheels. A manual pulls away with its engine
  held at its idle, the clutch slipping handing what the engine drives until the wheels reach the
  idle at the clutch (`tractionTorque` lands the engine on its floor at least, where it asked it to
  fall to the wheels' standstill and shut the throttle: in gear from rest the car never moved).
  At its redline an engine's limiter holds its torque to what brings it there, with the wheels it
  turns with or through what its slipping clutch hands, so a gear tops out at the speed it
  turns the redline at; Jolt, which has none, held the engine at its redline and left the wheels
  the torque that spun it past, some 9 % past that speed at half the car's redline. The car's default stays a sports
  car's six gears (the module's five, plus 0.50); pass `gears` for five. `gearbox:
'automatic'` (default) or `'manual'`: a manual one stays in `drive({ gear, clutch })`'s gear (held
  to the gearbox's, kept when left out). A tracked vehicle takes the shift times too
  (`vehicle.test.ts`, `vehicleCommands.test.ts`; each time timed on the module, `vehicleShifts.test.ts`).
- **Handling** (`VehicleDrivingSpec`, `vehicleDrive.cpp`; `vehicleSpec.ts` DRIVING): what the
  module's controller lacks for a player, every number a real machine's. Let go, a vehicle slows:
  `rollingResistance` (0.010 of its weight a car's, a modern road tyre's; 0.015 a motorcycle's and
  a tracked vehicle's), `airDrag` (½ ρ Cd A / m at ρ 1.2, per metre: the car's 0.29 on 1.95 m²,
  2.3e-4; the motorcycle and its rider's 0.5 m², 9.4e-4), `engineBraking` (its friction and
  closed-throttle pumping, an affine law of its speed: at the redline 0.4 of the car's peak torque,
  0.36 of the motorcycle's — 4.2 bar of mean effective pressure, `T = p V / 4π` —, 0.22 of that at
  no speed; the tank's 0.1, handed its tracks in gear through the gear as Jolt's tracked controller
  hands them its torque — Jolt sets that engine's speed from its tracks and never damps it in gear
  (`vehicleDrive.cpp` holdEngine) —; a car's and a motorcycle's `engineDamping` 0, the law all their
  friction, their torque curves a dyno's; the braking and a page's damping fall as the engine
  drives, so that an automatic's engine, its torque cut through a shift, slows by its friction onto
  its wheels in the next gear, within Jolt's step, whose gearbox then never shifts on through the
  shift) through an automatic gearbox that, both pedals released, shifts down only below twice its
  idle, blipping its engine up to its wheels at each shift onto a larger ratio, then once in neutral
  `coastBrake` (1 m/s²) brings it to rest. A vehicle's body keeps none of its own linear damping
  while it acts. The engine turns with 5e-4 kg·m² per N·m of its peak torque (the car's 0.24, the
  motorcycle's 0.042), a car's wheel with 0.9 and a motorcycle's with 0.6, their bearings and pads
  dragging 0.04 of their spin a second; an automatic shifts up at full throttle at the engine's
  peak power (the car's 5,600 rpm, the motorcycle's 9,000). Its pedals take `pedalTime` (0.2 s) to press and let go twice as
  fast, so a key tapped presses part way; its wheel goes back to centre in `centreTime` (0.15 s).
  A car's steered wheels, past a walk, point where their axle goes, turned into it by
  `steerGrip²` of their lateral grip's peak slip: full steering asks `steerGrip` (0.8) of their
  grip at any speed, never sliding them, and points them along a slide let go; 0 steers to the
  lock at any speed. `tractionLimit` (0.8, a motorcycle's 0.9; `null` none) holds the throttle to that share of
  what the driven tyres grip, so they never spin — at a launch the clutch slips, handing the
  wheels what their tyres take, and an engine off its wheels is brought onto them by the time its
  clutch grips, over what is left of the shift and of `clutchReleaseTime` (`vehicleDrive.cpp`
  tractionTorque) —: a tyre whose rim runs past the ground under it
  by more than twice the slip its curve's peak ends at is handed less, by that slip over its own,
  until it grips again (`vehicleHandling.test.ts`). `antiLock` (0.04; `null` none), a car's
  and a motorcycle's anti-lock: past a walking pace (the ground's under each wheel) each braked
  wheel is handed at each step the brake that brings its spin, within the step, to the ground's
  short by the slip its curve's peak ends at and `antiLock` (0.10 on the default curve): what its
  tyre grips there, on its ground under the last step's weight, and the spin to take off, never
  more than the pedal's. One stage: the controller applies every brake, the anti-lock's among
  them, once the wheels have turned this step — damped, a driven one handed the engine's torque
  — and before the tyres meet the ground, read on that spin; a driven wheel its clutch ties to
  its engine in gear is braked through the drivetrain's inertia, so that the anti-lock's brakes on
  the driven wheels bring each to its aim together (`vehicleDrive.cpp` stepDrivetrain,
  coupledStep, antiLockAim). The module stops a wheel outright under a brake
  past its spin's worth, so below some 7 m/s (the kit's car on stone) a wheel braked at its tyre's
  grip locked within the step: the anti-lock's brake, no more than its tyre grips at the step,
  sets the wheel's spin past rest by its impulse past it instead, its tyre turning it on within
  the step. So no braked wheel locks past a walking pace, each tyre held near its peak's slip,
  the driven ones in gear too, and the car steers as it stops. At a walking pace and below, and on a wheel the handbrake
  holds while it is pulled, the whole brake; the handbrake pulled on a driven wheel, the throttle
  let go, opens an automatic gearbox's clutch, which held the wheel to an engine the module never
  lets fall below its idle. A tyre locked while it slides past a walking pace grips as a sliding
  block, its friction along its curve at its slip all against its slide, shared along and across
  by the slide's angle (`vehicles.cpp` slideGrip): a car on
  locked tyres steers nothing, one under its anti-lock steers as it stops
  (`vehicleAntiLock.test.ts`).
- **Every setting.** Each wheel's spring (by frequency, or `suspensionStiffness` +
  `suspensionDampingRate`), `suspensionPreload`, `suspensionDirection`, `steeringAxis`, `camber`,
  `toe`, `suspensionForcePoint`, brakes (`brakeTorque`, `handbrakeTorque`), `wheelInertia`,
  `wheelDamping`, grip curves (`longitudinalGrip`, `lateralGrip` in radians), the live scale `grip`
  (default 1) and a track's `trackGrip` / `trackSlide`, every one overridden per wheel by
  `wheelSpecs[i]` (`vehicleWheelSpec.ts`); the chassis (`maxPitchRollAngle`, `enabled`,
  `solverPriority`, `velocitySteps`, `positionSteps`, `wheelTestInterval`, `wheelCast` ray / sphere /
  cylinder with `wheelCastRounding` or `maxWheelSlope`, `gravity`), the driveline (`engineInertia`,
  `engineDamping`, `differentials`, `limitedSlip`, `centreLimitedSlip`, `antiRollBars`; a
  differential or a bar given its wheels alone, as a scene's or a tool's JSON may, takes the rest
  from its declaration's defaults — a ratio of 3.42, the car's final drive, a split of 0.5, a
  limited slip of 1.4 and the whole engine's share, 1; a bar's 32,600 N/m, as stiff as the car's
  springs —, its wheels required, `vehicleSet.test.ts`), a
  motorcycle's lean controller (`leanFrequency` + `leanDamping` or `leanStiffness` +
  `leanDampingRate`, `leanIntegral`, `leanIntegralDecay`, `leanSmoothing`, `leanControl`,
  `leanSteerLimit`), a tracked vehicle's tracks (`sprockets`, `trackInertia`, `trackDamping`,
  `trackBrakeTorque`) and the handling's above (`vehicleSpecParts.ts`). Defaults are the module's own, the machines' where
  `VEHICLE_SPECS` says (`vehicleSpec.test.ts`). Words: `vehicleLayout.ts` (`VEHICLE_AT`, `WHEEL_AT`,
  counted lists; VEHICLE_TUNE carries the same words). `marks` (`VehicleMarksOptions`), live, is
  the page's alone: it writes no word, a `set` of it alone sends no VEHICLE_TUNE ([engine/tyre-marks.md](../engine/tyre-marks.md)).
- **Where a tyre stands.** A cylinder wheel is cast as Jolt's cylinder rounded by
  `wheelCastRounding` (`terrainWheels.cpp`), whose tread is flat across its width inside the
  rounding. On flat ground the cast meets that flat along a line and hands one end of it, the end
  the cylinder's support ties to its axle — the same side of the world for a left wheel as for a
  right one, swapped by a breath of roll —; Jolt's prediction between two casts ties the same way.
  The contact is taken where the tread bears its load: the foot of the wheel's centre on the
  ground, wherever that falls under the flat — a wheel square to the ground on its mid-plane,
  `contactPoint` there and the tyre marks with it —, and leant past it, the flat's low edge, where
  the rounded shoulder begins and the cast's point already is, reached as the lean grows, without
  a jump. Between two casts the wheel is told where it stands on the last contact's plane, of the
  same rounded cylinder. A motorcycle's tyre, rounded whole (1), has no flat: its point is the
  cast's (`vehicleTread.test.ts`). A wheel on no ground has no contact to foresee, and Jolt casts
  it only at its own turn among the wheels: a vehicle cast less often than each step casts every
  wheel at each step while one stands on none (`vehicles.cpp` driveVehicles) — cast one step in
  four, a car made stood on one tyre, then two, sank, rolled and slept rolled, its axle's tyres
  bearing 1 % apart once woken. A `wheelTestInterval` of 0 never casts, a wheel aloft or not.
- **Refusals** (`RangeError`, `vehicleRefusals.ts`): wheel not a body child, wrong wheel count, >16 gears, a gear, `reverse`, `finalDrive` or `clutch` not above 0, `shiftDownRPM` not above 0 or not below `shiftUpRPM`, `shiftUpRPM` not below `maxRPM`, `idleRPM` below 0 or above `maxRPM` (Jolt's own bounds), a shift time below 0, `maxTorque`
  below 0 or beside `torquePerKg`, a driving field (`rollingResistance`, `airDrag`,
  `engineBraking`, `coastBrake`, `pedalTime`, `centreTime`, `steerGrip`) below 0 or not finite,
  `tractionLimit` not above 0, `antiLock` below 0, a limited slip (`limitedSlip`, `centreLimitedSlip`, a differential's) not above 1, any of them not finite — none is `null`, the one writing of it a scene's or a tool's JSON has, `Infinity` refused (`vehicleCommands.test.ts`) —, `maxSteerAngle` out of (0, π/2) or beside `turnRadius`, a size not above 0, a wheel without bounds whose size is read, option its
  kind never reads, named with why, in the vehicle's options or a wheel's own (car: lean, tracks;
  motorcycle: `drive`, `steerGrip`, bars, tracks; tracked: `clutch`, `drive`, steering,
  `steerGrip`, `tractionLimit`, `antiLock`, bars, differentials, tyres, lean; published, frozen, as `VEHICLE_UNREAD_OPTIONS` (`vehicleUnread.ts`), what a form
  leaves out of a kind), a cast's option beside another cast, two ways to give one value
  (`reverse` / `reverseGears`, `antiRoll` / `antiRollBars`, `differentials` / `drive`,
  `limitedSlip`, `finalDrive`, a spring's or a lean's frequency / stiffness), each value past the
  module's own bounds, a wheel's named by its index (`vehicleRefusals.test.ts`), `suspensionTravel`
  not longer than sag `9.81 / (2π suspensionFrequency)²` less `suspensionPreload`, a `marks` field
  unknown or out of its bounds (`vehicleMarksFault`).
- **Tyre marks** ([engine/tyre-marks.md](../engine/tyre-marks.md)): after each step a tyre that slides
  lays rubber, by its slide and its load, and one on soft ground presses a print — a track its links
  —, as strips in the world's ring (`world.marks`, `world.clearMarks()`; the `marks` module).
  `v.set({ marks: { enabled, slideStart, slideFull, loadRest, contactWidth, treadPitch } })` sets a
  vehicle's own, live: `true`, 1.5 m/s, 6 m/s, `null` (its wheels' mean load), 0.85 of
  `wheelWidth`, `null` (0.04 m, a track's 0.15 m). The ground keeps `rubber` and takes `print`
  (0 to 1): a material's `PHYSICS_MATERIALS` preset — `asphalt` (1, 0), `sand` (0.05, 0.5), `snow`
  (0.05, 0.6), `grass` (0.1, 0.3), `mud` (0, 0.8), the others hard —, the material's own
  `rubber`, `print` over it, the body's (`physics.rubber`, `.print`) over that, or a height field's
  quad material (a terrain's `TerrainPhysicalMaterial.rubber`, `.print`) at the wheel's
  `groundMaterial` over all; each read at every step, a write marking from the next. A body that is
  not static takes none.
