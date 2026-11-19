# Vehicle sounds

The `vehicleSounds` module (`sdk-core/modules/vehicleSounds/`, `modules/vehicleSounds/`): what the
world's vehicles are heard making — each engine by its revolutions and its load, its limiter's
cut, each tyre's squeal as it slides and its roll on the ground, each knock of its body. On by
default, no part, no requirement, no family of code: its voicing rides with the physics, which runs
it after each tick, and every sample it plays is drawn by the engine, from no file. A world with no
vehicle costs nothing. It plays through the audio module's sounds (`object.sound`), so the world's
listener hears them placed on the vehicle, fading with the distance, shifted by the Doppler effect;
while the audio module is off they are held silent, as every sound.

## From a tick to the sounds

After each physics tick the page reads each vehicle's record into what it says (`noteState`,
`physics/vehicles/vehicles.ts`) and hands it, raw, to `voiceVehicle`
(`sdk-core/modules/vehicleSounds/voicing/voiceVehicle.ts`, through `voicing/engine.ts`): its
revolutions, the throttle its engine applied and its body's mass (`Vehicle._throttle`, `_mass`,
plain fields the record is read into), its speed, and each wheel's tyre words (`WHEEL_TYRE_AT`). The world's
vehicle sounds are found by the vehicle's scene (`vehicleSoundsOf`); the module off, or the
vehicle's own sound off (`vehicle.set({ sound: { enabled: false } })`), its sounds are let go.

A vehicle's first tick makes its voices (`VehicleVoices`): its loops are drawn off the tick, in
slices of a millisecond of a task (`VehicleSoundsStore.schedule`, the frame's `runInSlices`, which
the reverb's tail is drawn by too), one world's drawings one after another — one whose vehicle is
let go stops at its next slice —, then six `Sound` nodes are hung under its
body — `vehicle-engine` and `vehicle-engine-off-load`, `vehicle-tyre-squeal`, `vehicle-tyre-roll`
and `vehicle-tyre-roll-loose`, five loops that start silent, and `vehicle-knock`, played at each
blow —, and its body's contacts are listened for (`physics.on('contact', …, { leastImpulse })`,
from the least impulse a knock is heard at, its mass as the physics weighs it times
`vehicleSoundsImpactMinSpeed`: a lighter contact is made into no event; listened to again where its
physics, mass or that speed changes).
Each tick after writes the level and the pitch each loop asks, only where it moved past what the
ear tells apart (2 % of a level, 0.2 % of a pitch). A new engine drawing — its `cylinders`,
`strokes` or `timbre` set — cross-fades in over 0.1 s: the old loops faded out and taken off once
their fade ended on the audio's clock (the store's timer, `SoundTimer`), new ones fading in at the
level and pitch the old ones were written, so a parked car that ticks no more is heard on; none
restarted in place, a click. A vehicle taken out for good (`dropVehicleVoices`: removed, its body gone
or made again and not made back) and the module's stop take its sounds off it at once.

- **The engine.** Its pitch is its revolutions over those its loops were drawn at — the geometric
  mean of its idle and its redline, its idle read at a sixteenth of its redline at least, so a
  playback rate within a factor of four of 1, the audio's range, covers it from idle to redline,
  an engine idling at 0 too —: its firing note is `rpm / 60 ×
cylinders × 2 / strokes` hertz. Its level grows as its speed to the power 1.5 (30 dB a decade of
  revolutions, the lower end of the 30 to 50 measured on engines), full at the redline. Its load is
  the throttle the physics applied over the last step (`vehicle.throttle`: the pedal as the foot
  pressed it, less what a shift, the traction limit and the limiter cut, a shift's blip added),
  heard at the next tick through no filter of the sound's own, and crosses the two loops at equal
  power: on load the loaded loop, sharper, brighter and noisier; off it the unloaded one, 12 dB
  under. While the physics' limiter cuts the engine (the state's limiter word, `Vehicle._limiting`,
  written by the module's drivetrain), the fuel the accelerator asks is restored and cut whole 15
  times a second: the limiter's bounce, which the physics, holding the engine at its redline by a
  steady cut, does not make.
- **The squeal.** Each wheel on the ground: the smooth step of its slide — the hypotenuse of
  `slideAlong` and `slideAcross` — from the vehicle's marks' `slideStart` (1.5 m/s) to their
  `slideFull` (6 m/s), the slide a mark is laid from, times its load's share (`2k / (1 + k)`, `k` its
  load over the marks' `loadRest`, else the mean of its wheels on the ground) and the share of
  rubber its ground keeps (`readGroundMatter`: a road squeals, ice little, sand and mud hardly), at
  most 1: the rubber a mark would lay, by the law the marks lay by (`marks/ring/tyreLaw.ts`) — the
  wheels' grounds and that law read once a step for both (`heardWheelGrounds`,
  `marks/ring/wheelGrounds.ts`), the sounds hearing the last step the marks read, reading it
  themselves where the marks read none. The wheels' energy's mean is the
  level, every tyre sliding fully the loudest; the pitch rises with the loudest tyre's slide.
- **The roll.** The vehicle's speed to the power 1.75 (tyre/road noise rises 30 to 40 dB a decade of
  speed), none in the air, its pitch as the speed to the power 1/3 (its band a third of an octave up
  each time the speed doubles); split between the road's roll and the loose ground's crunch by the
  mean print of the grounds (sand and past wholly loose), the crunch some 3.5 dB louder.
- **The knock.** A contact of the body changes its speed by its impulse over its mass as the
  physics weighs it (`vehicle.mass`: its `mass`, or its shape's by its density; none listened for
  before the physics weighed it): none heard under `vehicleSoundsImpactMinSpeed`, its
  level as that speed over `vehicleSoundsImpactFullSpeed` (the 56 km/h of a frontal crash test),
  a knock's pressure growing with the blow's speed; a harder one rings lower.

## The loops

Drawn by `voicing/synth.ts` at 48 kHz, each holding a whole number of its periods, so it loops
without a seam: an engine's 1.5 s of whole cycles at its loops' speed (a cycle never longer: an
engine turning a few revolutions a minute is drawn at the speed one cycle fills it) — each cylinder's firing a
pressure pulse, a raised cosine over half the gap to the next on load, four fifths of it off load,
ringing the exhaust at 100 to 400 Hz (`timbre`) and decaying, the rush of the gas a burst of noise,
each firing's strength varying by 4 % on load and 10 % off it (the cycle-to-cycle variation of a
spark-ignition engine); a gas turbine (`cylinders: 0`) its whine and the roar of its flow —; a
second of squeal at 1 kHz wavering at 3 and 7 Hz with its harmonics over a band of noise; a second
of road roll in the 900 Hz tyre/road band over a rumble, and of loose ground's crunch, grains
under the tread; 0.8 s of knock, a 60 Hz thump, a 500 Hz panel ring and a crack. An engine's
sample is a few multiplications (its decays and oscillations carried from one sample to the
next); its loops are kept by their drawing (`voicing/buffers.ts`, eight engines), the shared ones
once a page, made by the page's `AudioBuffer` (`modules/vehicleSounds/world/life.ts`), which
needs no audio context.

## Cost

Per vehicle and tick: a read of its spec and settings' revision, three powers,
and per wheel a few operations, the ground's shares and the tyre's law read once a step with the
marks' (`heardWheelGrounds`; where the marks lay none, read here, `readGroundMatter` a few property
reads); at most ten writes of a sound's level or pitch, into its number fields (`Sound._volume`,
`_pitch`), each of the five loops moved heard again once by the audio module (`WorldAudio.changed`,
under a microsecond a sound, `docs/sdk/sound.md`, "Costs"). Nothing allocated past its first tick
but at a `vehicle.set`, a write of the settings and a knock heard — a contact under the least
knock is made into no event —: no fractional number goes into a call or out of
one, as a mixer's update (`world/animation/handOver.ts`). Six voices a
vehicle, the engine's priority over its tyres' when the world's voices (`maxVoices`, 32) run
short, a silent loop held virtual: an audio thread runs at most the voices the listener hears.

## Settings and API

- `world.vehicleSounds` (`vehicleSoundsOptions.ts`, the `vehicleSounds` family, the module's
  whole): `vehicleSoundsEngineVolume`, `vehicleSoundsTyreVolume`, `vehicleSoundsImpactVolume` (1
  each), `vehicleSoundsImpactMinSpeed` (0.15 m/s),
  `vehicleSoundsImpactFullSpeed` (15.6 m/s), `vehicleSoundsDistance` (240 m: the inverse distance
  law from 2 m round the body, silent there — the audio's `pointSource` curve), `vehicleSoundsDoppler` (1). Read by the next tick.
- A vehicle's own, `vehicle.set({ sound })` (`VehicleSoundOptions`, the page's alone, no word to the
  physics): `enabled`, `cylinders` (`null`: its kind's — the car's V8, the motorcycle's four, the
  tank's turbine, 0), `strokes` (4), `timbre` (0.5), `volume` (1).
- Every vehicle sound is of the class `vehicle` (`world.listener.mixClass('vehicle', …)`), which
  carries their overall level: no setting of the family doubles it.
- `world.modules.set('vehicleSounds', false)` lets every vehicle's sounds go.

The world's ambience — a city's bed of traffic and voices — is no part of it: the audio module
plays a looped sound of no attenuation (`attenuation: null`) and an audio volume's reverb and walls,
from a file; it has no ambience of its own (a bed drawn or zoned, scattered one-shots).
