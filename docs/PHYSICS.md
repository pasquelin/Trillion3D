# Physics

World option: [Jolt Physics](https://github.com/jrouwe/JoltPhysics) in a worker; a body = a mesh
with `physics` set. Module, worker, buffers: [ENGINE.md](engine/physics.md#physics);
cooked colliders: [COMPILER.md](COMPILER.md); SDK: [SDK.md](SDK.md).

```js
const world = createWorld('view', { physics: true }) // or world.physics.enabled = true
const floor = object.mesh(geometry.box(20, 1, 20), material.meshStandard({ physics: 'stone' }))
floor.physics = 'static'
const crate = object.mesh(geometry.box(1, 1, 1), material.meshStandard({ physics: 'wood' }))
crate.physics = 'dynamic'
crate.position.y = 5
world.scene.add(floor, crate)
crate.physics.on('contact', ({ other, impulse }) => console.log(other?.name, impulse))
```

Physics off: nothing fetched. First enable loads module and worker; earlier bodies are queued.
The physics is the `physics` module ([Modules](sdk/modules.md)): `enabled` is the page's word on it,
the same as `world.modules.set('physics', on)`, and `createWorld`'s `physics` writes it at creation.
A stronger word wins (the editor's: under its "off", `enabled = true` reads false and starts
nothing); `world.modules.clear('physics')` gives the word back to the weaker sources and the default,
off. Off, nothing runs; what was declared stays declared and is simulated again once it is back on.

## World

`createWorld(canvas, { physics: { gravity, budget, simulationRange, step, restitutionThreshold, penetrationSlop } })`;
each is also a live `world.physics` property, `step` as `fixedStep`.

| `world.physics.`       | Type                                                                                                                                                                           | Default                      | Refusal                                             |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------- | --------------------------------------------------- |
| `enabled`              | boolean: the page's word on the `physics` module; reads false after a fatal `error` (the module still on), and written `true` starts it again                                  | `createWorld`'s `physics`    | —                                                   |
| `gravity`              | live vector, or `'earth'`, `'moon'`, `'mars'`, `'none'`                                                                                                                        | `'earth'`                    | —                                                   |
| `paused`               | boolean                                                                                                                                                                        | `false`                      | —                                                   |
| `step(steps)`          | stands it still, then the next frames take `steps` fixed steps (1 by default), a frame's catch-up at most each; a world at rest takes none                                     | —                            | not a whole number from 1: `RangeError`             |
| `timeScale`            | number: 0.25 slow motion, 0 still                                                                                                                                              | 1                            | negative/infinite: `RangeError`                     |
| `simulationRange`      | metres around camera where bodies simulate                                                                                                                                     | `null`: follows `camera.far` | not `null` or finite > 0: `RangeError`              |
| `fixedStep`            | seconds of one fixed step (the option `step`); the next step takes it, in place (below)                                                                                        | 1/60                         | not finite > 0: `RangeError`                        |
| `restitutionThreshold` | m/s²: a landing slower than it × the step does not bounce; the next step reads it (`jolt_restitution`, Jolt's `mMinVelocityForRestitution`), no body made again                | 10                           | negative/infinite: `RangeError`                     |
| `penetrationSlop`      | metres bodies sink into each other before contacts push them apart: a ragdoll's part, a cast or pressed body rests this deep; the next step reads it (`jolt_penetration_slop`) | 0.005, the module's own      | not 0 to 0.1: `RangeError`                          |
| `budget`               | the envelopes, live (`world.budget.physics`, [Budgets](#budgets)); written whole, the keys given over the current ones, one session opened                                     | `DEFAULT_PHYSICS_BUDGET`     | not an object: `TypeError`; key, value: see Budgets |
| `water`                | `{ level, waves, density, linearDrag, angularDrag, current }` or `null`                                                                                                        | `null`                       | wave out of range: `RangeError`                     |
| `stats`, `error`       | read only                                                                                                                                                                      | —                            | —                                                   |
| `onStep(hook)`         | `hook(step, dt)` on the page at each fixed step, in order; returns what removes it (below)                                                                                     | —                            | not a function: `TypeError`                         |
| `stepDelay`            | read only: steps between the step a hook runs at and the state it reads                                                                                                        | 5                            | —                                                   |

**Options a session starts with, live.** A running world takes `fixedStep`, `restitutionThreshold` and `penetrationSlop` at
the next step, in order, the session kept (`jolt_fixed_step`, `jolt_restitution`,
`jolt_penetration_slop`): what was made with the step — the
restitution speed, the soft bodies' bend floors and held pressure, the vehicles' anti-roll bars —
is set again for it in place, every body, wheel, engine and gear moving on as it moved; the page's
clock owes its next steps in it and the water's waves run on unbroken (`liveOptions.test.ts`,
`restitutionLive.test.ts`, `fixedStepLive.test.ts`). `budget` sizes the module, which no running
simulation can resize: a write that differs ends the session and opens a new one on it at once,
the world carried over from one step of the old simulation. Each body is made again from the page,
those taken out kept out, each soft body made in its page's rest shape; then the state of every
dynamic body — a page's mesh, a model's body that moves its node, a ragdoll's part, a vehicle's
chassis: its place, turn, velocities and sleep —, each soft body's vertices with their velocities,
each vehicle's engine rpm, gear, clutch and shift timers, wheel spin, angle and suspension, the
slip its tyres last met, the part of its ground each touches, that ground's velocity there and the
way the wheel rolls along it (the ground's speed under each wheel its throttle and anti-lock read
before the wheels are cast again), the foot on its pedals — backing up on the brake or not — and
the hand on its wheel, the last step's length its tyres' loads are read over (written again by
the new module's first run, of no step, a tyre mark goes on unbroken), and the character's drive — its velocity in the air,
its jump held, its floor — is read out of the module that ends, after the steps sent to it, and
into the new one after the
commands that make the same things and before its first step, by Jolt's own `SaveState` and
`RestoreState` as it rolls a system back (`jolt_carry_save`, `jolt_carry_load`,
`sessionCarry.ts`); a body carried asleep is told asleep, and the page draws every body where the
new module's first step puts it. The new session sends nothing until the world is in; written again
before its first step answered (an editor's slider writing the budget every frame), it hands the
same carry on whole. The ended worker is kept until it answers, at most `CARRY_WAIT_MS` (2 s): past
it — once more when the page's own thread held the bound past by more than `CARRY_LATE_MS`
(100 ms), the answer then maybe queued behind it —, or when the world turns off meanwhile, it is let
go and the new session goes on without the carry, said by name (`PHYSICS_FAILED`, non-fatal). Every contact pair its handlers heard `enter` of
is told `leave` first — the session already gone from the world, so a handler that writes the budget
there opens no second one; the new session tells `enter` again of each it finds —, the steps asked
of a paused world and the water's time handed on. A scene query asked of the old session is answered
by its worker before it hands its world on; one still waiting for it, or asked of it after, is asked
of the new session, as is one the ended worker fails or is let go before answering — `PHYSICS_OFF`
only when the physics is turned off (`budgetReopen.test.ts`, `budgetCarry.test.ts`, `carryHandOn.test.ts`,
`queriesEnded.test.ts`, `carryModule.test.ts`). Not carried: what Jolt warm-starts a step from —
each contact's and joint's impulses of the last step, so the first step after solves them afresh
—, a ragdoll's reflexes, balance and get-up, a body frozen beyond the simulation range (made again
as the page last saw it), a body made at another scale since its session listed it — its shape,
centre of mass or rest another's —, and a body
not made yet when the new session takes the carry in (still loading, or past the budget: it starts
as made). Off, they wait for the next session. `memoryBytes` is bounded from the module's own
32 MiB (`PHYSICS_MODULE_BYTES`): a write under it throws `RangeError`, nothing reopened.

**Per step.** `world.physics.onStep((step, dt) => …)` runs on the page once per
fixed step, in order, a frame that catches up several running it before each, a paused world only
for the steps `step()` asks; `step` counts from the simulation's start, as a contact's `step` does,
`dt` is `fixedStep`. What it writes — `v.drive`, `v.set`, a velocity, impulse, force, torque or
place, a body or vehicle added or removed — lands on that very step, a force acting over it alone:
the frame sends each step apart, its writes then the step in a tick of its own (`advance.apart`).
Writes made outside the hooks go with the frame's first step, a force over the frame's time, a
kinematic body moved there reaching its place in that one step: moved in the hook, it moves each
step. While a hook is held, what the page reads of the simulation — a body's `velocity`,
`angularVelocity`, `asleep`, a vehicle's `speed`, `rpm`, `gear`, `wheelStates` — is the state of
`stepDelay` steps before (`MAX_CATCH_UP_STEPS + 1`, 83 ms at 60 Hz): the clock never owes a step
past the newest state by more, so it is always delivered, and the same writes at the same steps make
the same trajectory at any display rate or worker speed. Each tick's states are held for it, ten at
most, allocated once and reused (`stepReads.ts`); the bodies are drawn at their newest. A hook
added to a running world reads, for its first `stepDelay` steps, the state the page held as it
came; a world at rest runs its hooks and steps once they wake it; the world asks frames while one
is held. With none, a frame sends its steps in one advance, as before. A hook's throw is reported
and the step goes on; the world's disposal removes them all; a session opened again (a `budget`
written) counts from 0 (`stepHooks.test.ts`, `stepHooksLive.test.ts`, `stepReads.test.ts`,
`apartTicks.test.ts`).

**By name.** `enabled`, `paused`, `timeScale`, `simulationRange`, `fixedStep`,
`restitutionThreshold`, `penetrationSlop` and `budget` (whole; read back a copy) are read and written by name
too, as a form names them, once the fields are loaded (`const byName = await fields()`):
`byName.physics.get(world, field)`, `byName.physics.set(world, field, value)`, at the call, through
the member itself (its `RangeError`, its frame asked); another name or a value of another kind is a
`TypeError`, a disposed world an `Error`. The last write wins, typed or by name.

**Water.** Bodies under `water` are pushed by the weight of water displaced. Setting or removing
water wakes every dynamic body. `world.physics.waterSurface`: `height(x, z)`, `point(x, z, out)`,
`normal(x, z, out)`, `wavesNow()`. **Drawn water**: `sea.waves = world.physics.waterSurface`; `mesh.waves = null`
unlinks.

```js
world.physics.water = {
  level: 0,
  waves: [{ direction: [1, 0.25], wavelength: 44, amplitude: 0.55, steepness: 0.3 }],
}
sea.waves = world.physics.waterSurface
```

## Bodies

`mesh.physics = 'static' | 'dynamic' | 'kinematic'` or options `{ type, mass, shape, gravityScale,
sensor, ccd, decorative, friction, restitution, rubber, print, damping, collision,
maxAngularVelocity, centerOfMassOffset, inertiaScale, startAwake }`.

- **Shape** from geometry: box, sphere, capsule, cylinder = primitive (scaled); other mesh =
  triangles if static, convex hull if moving. A capsule of radius `r` whose cylinder is `2h` long
  is the sphere of its radius about its centre where Jolt's contacts on its side would lie farther
  off it than the `h` that sphere lacks at its ends: `r·(1 − √(1 − (0.02 / 2h)²)) > h`
  (`cCapsuleProjectionSlop`), the whole `r` for a cylinder 2 cm long or less — a body's, a
  query's and a ragdoll part's alike; the character keeps its capsule. Made so, a body is that
  sphere: given no mass, it weighs its matter's density times that sphere's volume, and it floats
  as that sphere; a ragdoll part, as its flesh over its asset's capsule.
  Dynamic `{ type: 'triangles' }` refused. `{ type:
'compound', parts }`: primitives with `position`, `quaternion`, one positive scale on all axes.
  `{ type: 'cylinder', halfHeight, radius, radiusBottom }` tapers from `radius` to `radiusBottom`,
  as `geometry.cylinder(radiusTop, radiusBottom, height)`. `{ type: 'heightField', sampleCount,
quad, heights, materials?, quadMaterials? }` (Jolt's `HeightFieldShape`, static alone): `sampleCount²`
  heights (3 a side at least, finite, `FLOAT32_MAX` no ground) `quad` metres apart from the
  object's origin, row by row along x; each quad of one of `materials` (`{ friction?, restitution?,
rubber?, print? }`, at most 254, a value left out the body's) by its rank in `quadMaterials`, 255
  (`HEIGHT_FIELD_HOLE`) a hole that no contact, ray, wheel nor the character meets (shape casts and
  overlaps still do). The page writes the arrays, then
  `mesh.physics.writeHeightField('heights' | 'materials', { x, z, width, depth })` sends that
  region alone (a height not finite, a rank of no material: `RangeError`), wakes what stands on the
  ground it changed and lifts by what it rose what raised ground would bury, the character too
  (`heightField.test.ts`); the terrain's components are such bodies
  ([terrain](sdk/terrain.md#collision)). Unbuildable shape, or stretched/mirrored compound:
  `PHYSICS_FAILED` (mesh named).
- **Place.** Dynamic body = direct scene child (`PHYSICS_NESTED`). `position.set` teleports dynamic,
  drives kinematic after it over the frame's fixed steps, pushing what it meets, decided as the
  frame's commands go: to where the node's move carries it by the time those steps reach — the
  frame's time less what the clock keeps short of a step; a position set after a frame (`onFrame`)
  stands at that frame's time —, less the lead it had as it set off, never one ahead of the
  simulation, so a node at a steady speed moves its body at that speed at every step, whatever the
  frames' lengths and whether the page sets it before the frame's commands or after its steps
  (`kinematicFrames.test.ts`). Set before the commands (an animation, the controller), the body is
  never past its node: as each frame's steps end it stands at the node's place at the simulation's
  time, between its last two, and it goes straight there over them, cutting a turn short — whether
  the node stops, turns back or leaps; only a departure's first move ends on the node's last place,
  ahead of that time by what the clock owes (under a step's travel), the move after it covering as
  much less. Set after a frame's steps, the next frame's steps run up to a frame past it, and the
  body is carried on along the node's last move: a node stopped or turned back at once is passed by
  at most what that move covers over the simulation's lead on it — the frame's simulated seconds
  less what its steps leave owed; the place it turned back at, where the body trailed the node, a
  frame later and by as much over the lead on that place —, and met again the frame after
  (`kinematicStops.test.ts`); a page that wants a stop met exactly moves its node in `onStep`,
  whose moves land on their step. Out of what the node's last move covered, the body goes only as
  fast as the node went before it, gaining as it gained, a speed counted once two moves running
  held it: a node set metres away in one frame or two running (put back, recycled, teleported, two
  long frames the catch-up cut short) brings its body onto it no faster. Its first move goes onto
  the node, its next two no further than the node's two poses, the third in full; a node gone
  faster at once carries its body on at its speed before over two moves, at its own from the third
  (`kinematicPace.test.ts`). Set before the commands, a frame's steps end within the node's last
  move, where none of this holds the body back. A node left unset a frame brings its body onto it
  with the next and leaves it still (`cookedMove.test.ts`).
- **Mass, matter.** `mass` in kg, else material density × shape volume. Material `physics: 'wood' |
'metal' | 'rubber' | 'ice' | 'stone' | 'glass' | 'asphalt' | 'sand' | 'snow' | 'grass' | 'mud'`
  (each preset also the `rubber` a tyre leaves and the `print` it presses, the tyre marks'), own
  `density`, `friction`, `restitution`, `rubber`, `print` over the preset; body `friction`,
  `restitution`, `rubber`, `print` override. `rubber` and `print` are 0 to 1 (else `TypeError` on
  a material, `RangeError` on a body) and read live by the next step's marks.
  `damping: { linear, angular }` = share of speed lost per second (`dv/dt = −c·v`; 0.05 default, 0 keeps all; negative: `RangeError`),
  set at creation. `mesh.physics.ccd = true` set later: motion quality changes at the next step.
- **Instance**, set at creation: `maxAngularVelocity` (rad/s, 20π: a
  faster spin is cut each step); `centerOfMassOffset` (`[x, y, z]` m, object's frame before scale:
  the body turns about it, inertia moved there by the parallel-axis theorem); `inertiaScale`
  (`[x, y, z]`, the inertia of the shape stretched so at the same mass: 2 along x turns it 2.5×
  harder about y and z); `startAwake` (`true`; `false`: asleep in the air until touched, pushed or
  `wake()`d, at its first making only, and unless launched: made again for a new scale, mass or
  parent, it is awake).
  Out of range: `RangeError` (`bodyInstance.test.ts`). Forms read these structured
  fields, `damping`, a body's `collision` (its profiles, channels, responses and `enabled` names)
  and `shape` (its kinds), and an object's `markedDepthStencilWriteMask` and `shadowCapsules`
  from `STRUCTURED_FIELDS_SCHEMA` (`trillion3d/llm`); its `lightGroups`, a set of switches,
  with its other fields (`OBJECT_DEFAULTS_SCHEMA.fields`, written by name by `fields()`).
- **Motion.** `mesh.physics.velocity` (read: last step's; write: launch), `angularVelocity`
  (rad/s, world axes; read: last step's; write: spin, zero stops it). A body is made with the
  velocities its physics holds: written before the frame that makes it (a ball launched as it is
  added), or its last step's when made again for a new scale, mass or parent (`launchVelocity.test.ts`). `applyImpulse(x, y, z)`,
  `wake()`, `asleep`. A velocity, impulse, force, force point or torque with a component not
  finite: `RangeError` naming it, before the simulation sees it (`objectPhysicsHost.test.ts`).
- **Forces.** `applyForce(force, point?)` (N, world frame; through `point` it turns the body too)
  and `applyTorque(torque)` (N·m) act over the simulated time of the frame that sends them, as
  the impulse `force × seconds` before its steps: applied each frame, the same push at any frame
  rate (`bodyPushes.test.ts`); paused, none. Over a frame of no step, sent with the next. A force
  held on a body of a world at rest wakes it and the world; a zero one
  through the centre of mass wakes nothing, through a point it does, as there
  (`restingPushes.test.ts`).
- **Events.** `on('contact' | 'enter' | 'leave')` gives other object — as a scene query names it:
  the model for its cooked or ragdoll bodies (`contactsNamed.test.ts`), and a ragdoll's `part` met —,
  impulse estimate, point, and `step`: the fixed step that found it, counted from the simulation's
  start — a tick's events in step order; a `leave` told because a body left, the step the world was
  sent to then (`tickResults.test.ts`, `touching.test.ts`);
  merged in body pair key order (`contactThreads.test.ts`). `contact` is a real touch: a pair that
  passes through each other — a sensor, or channels it `sense`s — tells `enter` and `leave`
  alone, at no impulse (`touching.test.ts`, `ragdollCollision.test.ts`). A `contact` handler may
  ask `{ leastImpulse }`: it hears none lighter, and the page makes no event no handler takes — of
  a name none listens to, or lighter than every `contact` handler asks (`_contactLeast`,
  `objectPhysicsHost.test.ts`): a knock heard past a blow costs nothing below it.

## Collision channels and responses

A body is on one of 64 channels and answers each channel `ignore`, `sense` or `stop`. Two bodies
meet by the lesser of the two answers: both stop = collide; lesser sense = pass through and report
(`enter` / `leave`); either ignores = no meeting. Channels 0–63, name or number:
eight engine's (`scenery`, `mover`, `avatar`, `sight`, `camera`, `prop`, `vehicle`, `breakable`),
six reserved (`reserved1`..`6`), fifty game's (`custom1`..`50`).

`collision: { profile, channel, responses, enabled }`. **Profile** sets the channel and a
response per channel (unnamed = `stop`): `ghost`, `solid`, `zone`, `movingSolid`, `movingZone`,
`walkThrough`, `avatarZone`, `avatar`, `observer`, `avatarSkin`, `prop`, `breakable`, `clearWall`,
`movingClearWall`, `trigger`, `ragdoll`, `vehicle`, `interface`. `responses` overrides channels,
`channel` the channel, `enabled` (`'off' | 'queries' | 'simulation' | 'both'`); unsimulated =
sensor. Left out: static `solid`, dynamic `prop`, kinematic `movingSolid`, `sensor` `movingZone`,
`decorative` debris `stop` to `scenery`, `ignore` to rest. Set at body creation. A channel, profile,
response, `enabled` or field written as before the collision words were renamed is read under its
new one, said once on the console (`RENAMED`, `renamedCollision.test.ts`; old -> new in
`scripts/rename/public-delta.md`).

```ts
// A trigger that only the avatar sets off, and a crate on a channel of the game's own.
door.physics = {
  type: 'static',
  sensor: true,
  collision: { profile: 'trigger', responses: { avatar: 'sense', prop: 'ignore' } },
}
crate.physics = { collision: { channel: 'custom1', responses: { avatar: 'sense' } } }
```

## Overlap queries

`await world.physics.overlap(shape, options)`: what a `sphere`, `box` or `capsule` meets at
`options.at` (`rotation`). `collision` (`{ channel, responses }`, default the scenery channel, all
stopped): by the rule above; `channels: [...]`: every body on those channels. `mode`: `'multi'`
(all, default), `'any'` (first met), `'stopping'` (first that stops it); `ignore` names a body to
pass through. Answer `{ hits: { object, stops, material }[], stops }`, engine-id order; physics
off throws `PHYSICS_OFF`.

```ts
const { hits, stops } = await world.physics.overlap(
  { type: 'box', halfExtents: { x: 1, y: 1, z: 1 } },
  { at: door.position, collision: { channel: 'avatar' }, mode: 'multi' },
)
const anyCrate =
  (
    await world.physics.overlap(
      { type: 'sphere', radius: 2 },
      { at, channels: ['prop'], mode: 'any' },
    )
  ).hits.length > 0
```

## Joints

`joint.fixed | point | hinge | slider | distance | cone(a, b, options)` joins two bodies, or body
and world (`b` `null`) — a body a mesh's, or a ragdoll's part's (`ragdoll.part('hand', 1)`,
[Ragdolls](#ragdolls)); `world.physics.add(j)` / `remove(j)`.

| Option                                                        | Meaning                                                                                                  |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `anchor`, `anchorB`                                           | connection points (distance: `anchor` end on `a`, `anchorB` on `b`); world point read at creation        |
| `axis`                                                        | hinge pin, slider rail, cone middle                                                                      |
| `limits: { min, max }`                                        | radians for hinge (−π to π), metres for slider/distance (default: its length), half angle `max` for cone |
| `spring: { frequency, damping }`                              | softens stop of hinge, slider, distance                                                                  |
| `motor: { mode: 'velocity' \| 'position', target, maxForce }` | drives hinge/slider, position measured from creation; `j.motor` changes it any time                      |
| `breakForce`                                                  | pull (N) past which joint breaks: `j.broken`, `j.on('break', fn)`                                        |
| `breakTorque`                                                 | torque (N·m) past which it breaks (not on point, distance, pulley, gear, rack)                           |
| `collide`                                                     | `false`: its two bodies pass through each other while it holds (an object in a hand); `true` by default  |

Tuning a kind lacks (motor on fixed joint): `RangeError`.

**Advanced joints**, same `add`, `remove`, `breakForce`, `motor`:

- `joint.swingTwist` (shoulder): `axis` swings within cone half angle `limits.swing`, twists between
  `limits.min` and `max`; motor drives twist.
- `joint.sixDof`: `x` along `axis`, `y` nearest world up, `turnX | turnY | turnZ` about them, each
  locked unless `axes` frees (`'free'`) or limits (`{ min, max }`); `spring` softens slide limits,
  `motor.axis` names driven axis.
- `joint.path(a, b, { path, loop, follow })`: `a` runs along a smooth track through `path` points
  (≥2, fixed to `b` or world), turning with it unless `follow` is `false`; motor drives `a` at a
  speed or to a point (1.5 = halfway between 2nd and 3rd). On a track fixed to a moving body, each
  bend takes v²·dt / R² of kinetic energy per second.
- `joint.pulley(a, b, { over, ratio })`: `a`, `b` hang on one rope over two world wheels; rope 0 to
  its length unless `limits`.
- `joint.gear(a, b, { axis, axisB, ratio })`: `b` turns `ratio` times per turn of `a`, opposite way;
  `joint.rackAndPinion(pinion, rack, { axis, axisB, ratio })`: rack slides along `axisB` `1 / ratio`
  m per pinion radian. Each needs its own hinge or slider, body as `a`, same axis. Gears stay in
  phase when `ratio` or `1 / ratio` is whole, else may slip under load.

## Vehicles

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
  [Camera controllers](sdk/canvas-camera-and-teardown/camera-controllers.md#camera-controllers)),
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
  the page's alone: it writes no word, a `set` of it alone sends no VEHICLE_TUNE ([engine/tyre-marks.md](engine/tyre-marks.md)).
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
- **Tyre marks** ([engine/tyre-marks.md](engine/tyre-marks.md)): after each step a tyre that slides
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

## Ragdolls

`await ragdoll.make(root, asset, { collision? })` makes the ragdoll of a skeleton: one capsule
body a part, one swing-twist joint to its parent part, a part kept off its parent and off the parts
it overlaps at rest. `root` is a compiled model, its bones its file's nodes at rest
(`model.skeleton`), or any node whose subtree holds skinned meshes (`mesh.skeleton`), its bones
their joints, ranked as their skeleton says (`animation.skeleton(bones, inverseBindMatrices,
ranks)`, the file's node ranks — a glTF skin's `joints` —, else their rank in `bones`), at their
bind pose in the root's frame. `await model.ragdoll(asset?, { collision? })` is the same call on a
model, the compile's `model.skeleton.ragdoll` when `asset` is left out. `asset` is a
`RagdollAsset` (`packages/sdk-core/src/physics/ragdoll/ragdollAsset.ts`) — its types JSON's (a role a
string, a side a number, a vector a list), so one read from a file is an asset as it stands, the
check, not the type, refusing a wrong value —, bound to the skeleton: a part naming its bone (`boneName`, which the compile writes) moves
the one bone of that name, whatever its rank there — a file saved again ranks its nodes anew —, of
several the one of its rank, a part naming none the bone of its rank (`bone`); `ragdoll.asset` is the asset bound, each `bone`
its bone's rank in the skeleton. Its code is a family of its own, fetched by the first call: a page
with no ragdoll downloads none of it, and its frames run nothing for it. It is simulated while the
root is in a world whose physics runs, whatever a model's `collision`; it is the skinned model's
collision, never its skin at rest ([Compiled models](#compiled-models)); parts are bodies of
`budget.physics.bodies`, of the `Ragdoll` collision profile unless `collision` says otherwise, and
contacts and scene queries name the root (`ragdoll.model`). Refused (`RangeError`, by name): a root
with no skinned mesh below it, skeletons giving two bones one rank, a part naming a bone none
bears, or several none of its rank, and every problem `ragdoll.check` names.

```js
const body = await model.ragdoll()
body.mode = 'active' // stands as animated, reacts to hits
const legs = ['pelvis', 'thigh', 'calf', 'foot']
for (const part of body.parts) part.blend = legs.includes(part.role) ? 0 : 1
body.hit(point, { x: 0, y: 0, z: -40 }) // the upper body flinches, the legs walk on
body.fall() // limp: it braces and guards its head as it falls
body.on('settled', () => body.recover(0.5)) // back to the clip, eased

const man = await other.ragdoll()
man.mode = 'active' // on its feet: it balances, staggers, falls bracing, gets up
man.getUpClips = { faceUp: clips.upFromBack, faceDown: clips.upFromFront }
man.on('lostBalance', () => sound.play('oof'))
man.hit(chest, { x: 0, y: 0, z: -60 }) // steps to catch it; harder, it falls
man.reflexes = { balance: 0, brace: 0, protectHead: 0, writhe: 0, getUp: 0, stagger: 0 } // plain

const guard = await soldier.ragdoll()
guard.mode = 'active'
world.physics.add(joint.fixed(guard.part('hand', 1), rifle, { collide: false })) // in hand
guard.weapon(1, {
  object: rifle,
  muzzle: [0, 0.05, 0.6],
  direction: [0, 0, 1],
  support: [0, 0, 0.3],
})
guard.aim(target.position) // both hands, its line of fire through the point
guard.lookAt(target.position)
guard.shot(point, { x: 0, y: 0, z: -8 }, { knees: 1, arms: 'wound' })
guard.grab(ledge, { hands: 0, strength: 1500 }) // a falling body catches it and hangs
guard.tuning = { teeter: { drop: 0.6 } } // a ledge is 0.6 of its own leg
```

| `ragdoll.`                                                              | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Default                            | Refusal                                                                                                                                                                                                                                                                                                                                                              |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mode`                                                                  | `'animated'`: kinematic, follows the clip, pushes what it meets; `'active'`: muscles and hold drive it toward the clip, it reacts to hits; `'limp'`: plain ragdoll. `'animated'` set from another is back on the clip at once, bodies put there still, a paused world's too: the editor's simulation stop; let go from `'animated'` (`'active'`, `'limp'`), each part keeps the speed the clip and the model gave it only as far as they go on moving it, none where they hold it still                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `'animated'`                       | other: `RangeError`                                                                                                                                                                                                                                                                                                                                                  |
| `strength`                                                              | every part's muscle at once                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | 1                                  | outside 0–4: `RangeError`                                                                                                                                                                                                                                                                                                                                            |
| `hold`                                                                  | in `'active'`, how firmly parts are held at the clip's place in the world (1 stands as animated; 0 muscles alone: it keeps its shape, not its balance)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | 1                                  | outside 0–1                                                                                                                                                                                                                                                                                                                                                          |
| `parts[i].strength` / `.blend`                                          | a part's muscle (1 holds its limb out against three times its weight) / how much of its body is drawn (0 the clip exactly; in `'active'` a part of blend 0 is kinematic and holds its children, which alone react)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | 1 / 1                              | outside 0–4 / 0–1                                                                                                                                                                                                                                                                                                                                                    |
| `parts[i].pose`                                                         | a part's own pose over what drives it (`{ plane, normal, twist }`, radians about its joint's plane axis, its normal `twistAxis × planeAxis` and its twist axis; the row `jointPose`; its law: **A part's own pose** below); `null` gives it back; kept over `setAsset`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `null`                             | the root, a turn outside −π–π or none of the three: `RangeError`                                                                                                                                                                                                                                                                                                     |
| `parts[i].position`, `.quaternion`                                      | where the part's body stands now (the clip's place when `'animated'`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | —                                  | read only                                                                                                                                                                                                                                                                                                                                                            |
| `part(i)`, `part(role, side?)`, `below(part)`                           | a part, the parts hanging from it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | —                                  | none: `RangeError`                                                                                                                                                                                                                                                                                                                                                   |
| `hit(point, impulse, part?)`                                            | pushes the part nearest `point` — or `part`, named, or its rank — (N·s, world); returns it; an `'animated'` part takes none, nor a demoted ragdoll. Asked before the ragdoll is made, or in the frame its mode changes, it lands once its bodies are simulated — the last 16 asked before it is made                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | —                                  | a number not finite: `RangeError`                                                                                                                                                                                                                                                                                                                                    |
| `shot(point, impulse, reactions?, part?)`                               | a bullet: `hit` — on `part` when one is named —, and the body reacts as a shot one: `{ snap, spin, guts, knees, look }` each 0–1 — a flinch (the struck joint twitches some ten degrees, peaking 0.05 s in: `tuning.shot.snapAngle`, `snapTime`), a turn about its height for a hit off its axis, its balance off as well (its legs' through a foot on the ground, its stance turned back to the clip's heading after at `tuning.shot.turnBack`; off its feet the bullet's own push alone), doubling over a belly hit, down on its knees before it goes limp and falls on (`'kneeled'`: shins folded back under it, hips over its knees, held by its hips and knees against the ground so a hard shove topples it, trunk sagging, `tuning.shot.kneel…`; an `'active'` one's, whatever its balance reflex), its head to the wound then to where the shot came from (below 1, that share of the way there from where the page's look holds it, else from the clip's) —, `arms`, a reaction time after the bullet, in and out over a moment: `'wound'` (a hand on the wound, none for one on the back of its trunk), `'brace'` (both held out toward where it falls), `'windmill'`, `'aim'` (kept on their aim), `'none'`; a hand that holds a weapon, grips, reaches for a grab or is held by a joint the page made keeps to it, and falling they give way to the brace. Taken in the very frame of the `fall()` that lets it go; an `'animated'` or demoted one takes none; returns the part                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | 1, 0.5, 1, 0, 1, `'wound'`         | outside 0–1, a name or arms none, a number not finite                                                                                                                                                                                                                                                                                                                |
| `lookAt(point \| null)`                                                 | `'active'`: the head turned toward a point of the world as a neck turns it — aside at most `tuning.look.most`, up or down `tuning.look.pitch` of that, a point within `tuning.look.behind` of straight behind keeping the side it turned to —, within its neck's limits, until `null`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | —                                  | not finite                                                                                                                                                                                                                                                                                                                                                           |
| `weapon(side, weapon \| null)`                                          | what the hand on `side` (-1, 1) aims with: `{ object, muzzle?, direction?, support? }` in the object's frame — a simulated object the page joined to the hand; `support`, where the other hand holds it. Until its body is simulated it waits; given what the hand holds already, nothing changes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | bare hand                          | a side not ±1, a direction of no length                                                                                                                                                                                                                                                                                                                              |
| `aim(point \| null, side?)`                                             | `'active'`: the arm on `side` (0 both) points its weapon's line of fire — a bare hand, its hand — at the point, each arm at its own (`aim(p, -1)` then `aim(q, 1)`), the other hand on the support, until `null`, sweeping there at `tuning.aim.speed`, up to it and slowing over `tuning.aim.rise`; a point nearer than the hand draws it in, the arm never turns behind the back, a side with no arm takes none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | —                                  | a side none, not finite                                                                                                                                                                                                                                                                                                                                              |
| `grab(point, { object?, hands?, strength?, pull? })` / `release(side?)` | `'active'` or `'limp'`: the hands reach for the point and grip it once one touches, each hand its own grip, held by a joint until `release`, or a pull past `strength` N — as its body's strength and its hand's endurance leave it once `tuning.grip.load` is above 0, whole as made — or past what the hand holds (`tuning.grip`: as made, whatever it grips; **By its hands** below) (a hand holding fast counts its twist too, as the pull it makes at the fingers) — asked again then, the hand reaches anew —; on `object` the point is in its frame and carried by it — named each frame where the object carries it, nothing changes, and a gripping hand asked anew within `tuning.grab.near` of its grip keeps it —; left out, on the static body it stands in, if any; a free body — dynamic, held by no joint of the page's, no ragdoll's part — no heavier than the ragdoll is gripped fast and carried, weighed in its balance as far as its arms' strength bears it (**With an object in its hands**), a heavier one, as anything else, by a point the hand turns about, the body hanging from it; a reaching hand lays its end on the surface its way from the shoulder to the point meets of what it grabs, slowing onto it, never pressing into it, and grips where its end touches — anywhere on `object`; on the static scenery within its hand's length, its end's radius and `tuning.grab.near` of the point —, the end of its arm then passing into what it grips, closed around it; `pull` 0 keeps each arm as it gripped (it hangs at arm's length), 1 a pull-up, its muscles `tuning.grab.hang` of the page's (8 as made: a pull-up stops short at the elbows; a person's some 12); two hands on one point take it `tuning.grab.apart` apart — a hand asked beside its other hand's grip, alone or with it, `tuning.grab.apart` from that grip —; hanging, its free arm neither braces nor circles; moved at once to another place it lets go and reaches again / lets go                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `hands` 0, 0, 0                    | outside its bound, a side none                                                                                                                                                                                                                                                                                                                                       |
| `gripping`                                                              | a hand grips (`'grabbed'`), until the last lets go (`'released'`); made again, a grip it had is told on while its new bodies reach for it, let go once they reach for none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | —                                  | read only                                                                                                                                                                                                                                                                                                                                                            |
| `damping`                                                               | `{ linear, angular, tumble, tumbleAbove }`, live: each part's body's, and the whole body's spin past `tumbleAbove` rad/s (a somersault, a cartwheel)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | 0.05, 0.05, 0, 0                   | outside 0–100, a name none                                                                                                                                                                                                                                                                                                                                           |
| `tuning`                                                                | what fits its behaviours to its body, by behaviour then value (`RAGDOLL_TUNING`); set, the values given replace theirs, kept over `setAsset`; read only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | the table's, the asset's over them | past a value's bounds, a name none                                                                                                                                                                                                                                                                                                                                   |
| `resetTuning()` / `resetReflexes()` / `resetDamping()`                  | its tuning as its asset gives it: every value set on it since forgotten / its reflexes, its damping at their defaults again                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | —                                  | —                                                                                                                                                                                                                                                                                                                                                                    |
| `measures`                                                              | `{ height, leg, arm }` at rest, metres: what the tuning's lengths are counted in                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | —                                  | read only                                                                                                                                                                                                                                                                                                                                                            |
| `fall()` / `recover(seconds)`                                           | `'limp'` (its fall's reflexes on unless set to 0; it stays down) / back to `'animated'`, the drawn pose blended into the clip's, eased, exactly the clip's at the end; where the model stands (move it to `parts[0].position` to get up where it lies)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | — / 0.5 s                          | `seconds` outside 0–60                                                                                                                                                                                                                                                                                                                                               |
| `reflexes`                                                              | `{ balance, brace, protectHead, writhe, getUp, stagger, teeter, overWall, windmill }`, live; set whole, the fields given replace theirs                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | 1, 1, 1, 0.5, 1, 1, 1, 1, 1        | outside 0–1, a name none: `RangeError`                                                                                                                                                                                                                                                                                                                               |
| `getUpClips`                                                            | `{ faceUp?, faceDown? }`: the clips `getUp` plays, from their first frame, lying as the body does; none: up by its own muscles (`act('rise')`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `null`                             | —                                                                                                                                                                                                                                                                                                                                                                    |
| `fallen`, `settled`                                                     | root dropped `tuning.fall.fallen` (half) of its standing height under its target — not while its balance holds it on its feet, however far under its model it landed, nor while it rides on its legs what gives under them (`act('bounce')`) —, or lying after a fall as the writhe reads it (**Reflexes** below) — until back within `tuning.fall.risen` (a quarter) and no longer lying, or `'animated'`; every part at rest (asleep, or rested after its fall)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | —                                  | —                                                                                                                                                                                                                                                                                                                                                                    |
| `on(event, fn)`                                                         | `'stumbled'` (a step to catch its balance, once a stagger), `'lostBalance'`, `'braced'` (a hand down in the fall), `'fallen'`, `'settled'`, `'gotUp'`, `'teetering'` (held at a drop's edge), `'overWall'`, `'grabbed'`, `'released'`, `'kneeled'` (on its knees after a shot), `'torn'` (a part torn off, `tuning.tear`: `fn(part)` told each part as it is torn), `'struck'` (a moving body's blow its reflexes answered: `fn(part, by)`, the part and what struck it); made again, it tells nothing it told already                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | —                                  | other: `RangeError`                                                                                                                                                                                                                                                                                                                                                  |
| `demoted`                                                               | let go by the level of detail                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | —                                  | —                                                                                                                                                                                                                                                                                                                                                                    |
| `perform(id, params?)` / `show(id, params?, stimulus?)`                 | a behaviour of the catalogue (`RAGDOLL_BEHAVIOURS`, 96 rows by family: its trigger, params, tuning, the events it tells, the state it ends in): started by its trigger — a reflex's weight, a shot with one reaction, a call, a setting, an act — a row of a gait setting its group of the tuning, its params, first —, a group of the tuning —, each param at the row's default unless given, a push counted in the body's legs a second — `balance`, `balanceSettings`, `balanceReset` and `tripLow` push by a tip, the same lean on any body — and a point by the body, so a row is sized to any body — its hit or shot strikes the part of its role on its capsule's side the push comes from, and its joints' limits scale from the asset last given, however often, set in place on its live joints (its bodies, their motion, its grips and the hits asked kept; a body at rest stays at rest, the limits holding once it wakes; asked again as they stand, nothing is sent; a row of a group of the tuning sets the values given and those it sets of its own, no other; a row that strikes the body strikes the part nearest `params.at` when given; the part struck returned) / played on the body as it stands — the state it starts from (`from`) and the scene it needs (`needs`) are the caller's to stage first, or `show(id, params, stimulus, world, options?)` stages them itself (its scene built about the body's place and heading, sized by its measures and `RAGDOLL_STAGING` — `options.staging` —, the body brought to its start, each other body made on `options.another()`, its code fetched on first use; resolved once shown with a `RagdollStaged`: its `object`, `about`, `others`, `nodes`, the `part` struck, `dispose()`) —: the reflexes its row sets, its trigger, then what its row does to the body (a shove — on ground that holds its soles, a set speed steps a body on short soles and none on long ones —; a tip, a shove sized to carry its capture point `past` legs beyond its soles' front; a hit; its object thrown at it) — or `stimulus`, given in its place (`{ kind: 'none' }`, a shove another way or harder) — a gallery's or an editor's preview; what a row sets (reflexes, damping, tuning) stays set                                                                                                                                                                                                                                                                     | the row's                          | an id or a param none, a param past its bounds, a part or a role the body lacks, `'attach'` (a joint the page adds): `RangeError`, the ragdoll left as it was; staged, rejected with a `RangeError` for a staging value past its bounds, a model in no scene, a row with other bodies given no `another`, a start not reached within its wait (its scene taken away) |
| `act(name, options?)` / `acting(name)`                                  | what it is asked to do beyond its reflexes (`RAGDOLL_ACTS`, 48 acts, each with its summary, what it takes and its own number's unit and bounds): leans (`'lean'`, `'hipsLean'`, `'forceLean'`), postures (`'crouch'`, `'curl'`, `'pedal'`, `'circleArms'`), conditions (`'shiver'`, `'spasm'`, `'flail'`, `'sway'`, `'health'`, `'fatigue'`, `'injuredArm'`, `'injuredLeg'`, `'giveWay'`, `'avoid'`, `'friction'`, `'weightless'`, `'afloat'` in the world's water), its arms held (`'guard'` up, `'clutch'` at a part of its own), reactions over by themselves (`'flinch'`, `'dodge'`, `'recoil'`, `'blast'`, `'yank'`, `'strike'` — a punch, a shove) and forces held (`'force'`, `'drag'`, `'lift'` — at no speed, a part pinned where it is —, `'stream'`), on its feet (`'oneLeg'`, `'hop'`, `'staggerWalk'` — a gait with no clip —, `'beam'`: **On its feet** below), by its hands (`'dangle'`, `'mantle'` up a ledge, `'ladder'`: **By its hands** below), with an object in its hands (`'carry'`, `'pushPull'`, `'throwObject'`, `'catchObject'`, `'swing'`: **With an object in its hands** below), by a wall (`'wallSlide'` down it to sit, `'wallPush'` its hands on it: **By a wall** below), on the ground (`'rise'` up with no clip, `'crawl'`: **On the ground** below), with another body (`'carried'`, `'holdHands'`, `'carryBody'`, `'grabAndThrow'`, `'crowd'`: **With another body** below), in a medium (`'swim'` afloat, `'bounce'` on what gives under its feet: **In a medium** below), in a vehicle (`'ride'` seated in it, `'belt'` strapped to it: **In a vehicle** below); several run at once, each by its `weight`; `options` are what the act takes — `toward` a way, `at` a point, `object` what it is about (its point then in the object's frame, carried by it) — another ragdoll's part for an act with another body —, `random` a way of its own, `part` — with `twin`, the same part of the other side too: both wrists, both ankles — and `side`, `value` its own number, a length or a speed in the body's legs —; an act not asked runs nothing and casts nothing, a held act asked again as it stands writes nothing, `null` lets go of it, one over by itself starts anew each time; an `'active'` ragdoll's, a `'limp'` one taking what asks no balance of it; what pushes or draws it for as long as it is held (`'forceLean'`, `'force'`, `'stream'`, `'drag'`) its steps follow, however many — a free arm drawn by its wrist reaches for its rope's end / whether the act is held | the act's (`RAGDOLL_ACTS[name]`)   | an act none, an option the act takes not, a number past its bounds, a way of no length, a part the body lacks: `RangeError`, the ragdoll left as it was                                                                                                                                                                                                              |
| `is(state)`                                                             | whether it is in a state of `RAGDOLL_STATES` as the simulation last told: `'standing'` (neither limp, fallen, its balance lost, on its knees, carried, seated nor hanging), `'stumbling'`, `'teetering'`, `'lostBalance'`, `'braced'`, `'kneeling'`, `'overWall'`, `'fallen'`, `'faceDown'`, `'settled'`, `'gripping'`, `'gripLeft'`, `'gripRight'` (that hand gripping, each while its own grip holds), `'acting'` (an act that moves it at work), `'floating'` (nothing weighing on it), `'hanging'` (off its feet, lifted by a part or hanging by its grips from what they hold — never from what it holds fast or an act took to bear —, held by a belt's straps, or letting itself down into a seat till it is in it), `'pulled'` (a rope of a `yank`, a `drag` or a `lift` holds a part of it), `'broken'` (a joint of it broken, `tuning.fracture`; `part.broken` says which), `'passive'` (nothing to stand on: no balance), `'carried'` (borne off its feet, `act('carried')`: never fallen then), `'seated'` (its pelvis in the seat it rides in, `act('ride')`: never fallen nor standing then), `'torn'` (a part torn off, `tuning.tear`; `part.torn` says which), `'animated'` (the animation's alone: its mode `'animated'`, no `recover` still blending)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | —                                  | a state none: `RangeError`                                                                                                                                                                                                                                                                                                                                           |
| `setAsset(asset)`                                                       | the editor's live edit, one call an undoable edit: the whole asset swapped, bodies and joints made again where it stands; a part on a bone a part moved is that part still, its frame, strength, blend and pose kept, one on another bone hangs from the part above it as the clip holds it; one at rest lies on at rest, nothing told again — one the level of detail let go of in its fall falls on —; one in motion goes on as it moved, each part at its body's speed and spin, a part on a bone new to it as its parent there, its reflexes' phase and status kept, nothing told again; an `'active'` one whose model was moved farther than its `tuning.body.teleport` since is made on the clip there, as a teleport puts it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | —                                  | as `ragdoll.make`, the ragdoll left as it was                                                                                                                                                                                                                                                                                                                        |
| `dispose()`                                                             | out of the physics, bones back to the clip                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | —                                  | —                                                                                                                                                                                                                                                                                                                                                                    |

- **Pose.** Bones are posed through their own nodes — a model's (`model.bone`), or the joints of a
  root's skinned meshes —, as a clip poses them, and told to the world once per frame: GPU skinning
  reads them as an animation, every skinned mesh they bend following. A part's bone is
  drawn between the clip's pose and its body by its `blend`, in its parent's frame; bones between
  parts follow as the clip poses them. The clip's pose is read from the nodes each frame, never the
  ragdoll's own write. Placements of one manifest share their graph, hence their bones.
- **Drive** (`ragdollDrive.cpp`). Kinematic parts are moved onto the clip's frames over the frame's
  steps. Simulated parts: each joint's motors turn the part toward the clip's turn in its parent's
  frame (a 4 Hz spring at strength 1, its torque at most three times its subtree's weight held out);
  a joint an act has bear a load — a limb pressing on the ground, an arm holding what it carries —
  is stiffer, giving its whole torque within `muscle.give` (0.25 rad) of its target, as a tensed
  muscle stiffens with what it holds: a spring's rate is that of the inertia it turns, and the light
  parts of such a limb gave the load long before their torque (no stiffer than 15 Hz at a 60 Hz
  step); a limb that bears nothing keeps its rate. The hold springs each part toward the clip's frame in the world (3 Hz, critically damped, its
  motion followed, its weight carried by its share). Each part's mass is held within
  `MASS_RATIO` (2) of its parent's along each chain, their total kept (`partMasses`, where Jolt's
  `Stabilize` holds 0.8 to 1.2), a parent's inertia raised to its children's (`stiffen`); its
  joints' solve is `muscle.velocitySteps` and `positionSteps`. The module's per-step controller
  (`RagdollController`, `ragdoll.h`) reads the parts and writes motor targets and strengths: the
  reflexes are controllers of their own.
- **Reflexes** (`ragdollReflexes.h`, each control law written there). The module's controller of the rig runs them each step, before the bodies move,
  deterministic and allocating nothing; all at 0, the pose follower runs alone, bit for bit and at
  the cost it had. _Balance_ (an `'active'` ragdoll on simulated legs): the linear inverted pendulum
  over the planted feet — the centre of pressure at the capture point plus its error to the
  animation's centre, held in the feet's polygon, the ground's force carried past it while the
  angular momentum the trunk's bend and the arms' circling take lasts (a flywheel, as Pratt's) —,
  its ankles, standing steady within its soles, pressing on along that line: its capture point
  brought back onto its goal as fast as its muscles answer (that way shrinking as e^(−t/T),
  T = 1/(2π·`tuning.muscle.frequency`) the time its muscles answer in, the same over any step of
  the world) — what its lean into a push grows by as it comes to feel it taken back with the rest
  —, as far as its soles reach, and that goal leant toward what a hand reaches for within its reach, or
  holds on to by a point, past the reach its posed arm keeps (`tuning.aim.farthest`), as far as
  brings it within that reach and its soles let it — and, while an act of its own throws it
  (a dodge), carried along that way up to its capture point for the act's time, at an edge
  too: it comes to rest where it is thrown —; the pose held about the centre of mass by holds
  that give the body no momentum of their own — nor does the grip that holds a planted sole
  where it stands, whatever it passes up its leg: the ground gives the body its push alone
  —, a part asleep woken once its aim moves on past how far the world lets a body drift and
  still sleep (a tiring body's sinking pelvis follows its stance down), the legs on their
  ankles by two-bone IK; a _step_ lands an ankle at the capture point — on its own side of the other
  planted ankle and, wherever the stance its soles then make holds that point, under its own hip
  beside it as the pose stands them apart; its foot carried round the other leg, never through it —,
  on the ground found there (down a kerb, up one), from a foot on the ground — the leg in
  the air of a body on one foot —, a reaction time (`tuning.body.reaction`) after its feet no
  longer hold it — thrown by an act of its own, on the feet it was thrown off, they hold it along
  that way as far as their soles' ends, not their rounding, and its reaction to the catch that throw
  asks (its capture point carried no farther than the throw alone carries it from where it stood,
  read from its planted ankles) runs from the act's ask —, the next steps of a row at once; past a
  step's reach, four steps, no foot down (a step on its way or not: no step in the air, no push from
  a ground it is off) for longer than its flight lasts, up at the speed it left the ground at and
  down from its top by `tuning.fall.land` — from less it lands on its feet, its legs giving, and
  stands on the ground it landed on, however far under its model: a step down, a kerb, a low wall
  jumped off, a hop; thrown up past `fall.land` over where it left, it waits for no landing; legs
  that push no more than its weight give way under the landing; and in the air its holds keep its
  shape and push its centre nowhere —, a trunk tilted 60° or a pelvis dropped a third of a leg, the
  holds let go: `'lostBalance'`, a fall. Fallen with its balance off or on legs the animation moves,
  its fall begins all the same, and its reflexes after. _Brace_: the chest's ballistic path is
  cast through the scene; the hands reach the impact beside the shoulders, elbows giving as it
  comes; once one touches, each is pressed onto the ground where it stands, never reaching on for an
  impact re-predicted ahead of the chest, its shoulders giving with its elbows: down when the chest
  lands; `'braced'` while a hand is down on a surface, until it lies, and a body hanging by a grip
  braces with no arm. Its legs carry what its hands leave while a sole stands, each joint — its
  ankle as its knee — at the torque its share makes about it, giving as the body comes onto them;
  down on one knee, a sole on the side of it the body comes down onto bears with it, as a person
  leans on the foot before them, and a foot it pitches away from, left behind, bears nothing.
  _Protect head_: the head's impact first off its feet — on them it topples about its soles, its
  head coming down with its chest —, or a reaction time after a hit on
  it (a body striking it too): hands beside the head — once braced, a hit on the head alone lifts
  them off the ground —, chin down; standing, the arms rise there and go back, never thrown. _Writhe_: lying — its fall
  landed on the ground, or still across a wall or a rail however high, its centre slower than
  `tuning.fall.landStill` and gathering no speed —, a fading swing about the pose it fell in
  (`tuning.writhe.angle`, the slowest joint every `tuning.writhe.period`, at `tuning.writhe.tone` of
  its muscle, over `tuning.writhe.time`), its muscles fading with it, then relaxed, a limb let down
  where its weight takes it, its swing damped; at rest it is `settled`, face up or down, until it is
  stirred for good — moved fast, or for as long as it took to rest, by more than its own weight
  gives it as it sinks: a tap leaves it at rest, and so does a limb coming down after it, the side
  it lies on told afresh. Gone limp on its knees after a shot (`knees`), or knocked out
  (`act('giveWay')`), nothing poses it — no writhe, no tone, no act asked before, none keeping it
  from rest or awake but while its level changes (`tuning.body.ease`) —, what is done to it acting
  on it all the same (a force, a pull, a blast, a stream, its weight, the water, a belt): knocked
  out, till it comes round; limp after a shot,
  till the page asks an act of its muscles at some weight, as it did not a moment before — its
  get-up's `act('rise')` too; not one that only weighs on what it does (`health`, `fatigue`,
  `injuredArm`, `injuredLeg`, `avoid`, `friction`), one done to it, nor `act('carried')` at a
  `value` of 0, borne limp —, which takes it at once, tipping over on its knees still or not; till
  it is shot again once off its knees — shot on them, it kneels on limp —; or till the page takes
  it back (`recover`).
  _Get up_ (the page's, `ragdollGetUp.ts`): an `'active'` ragdoll at rest is turned and moved
  so that `getUpClips`' clip of its side lies where its body does — down on
  the ground it lies on: fallen off a ledge, it rises where it landed —, blended in
  as `recover` does — a bone the clip turns and the model's animation does not blends back to the
  animation's value, never to the pose the ragdoll drew it lying in —; its bodies are set on that
  blend, from where they lay into the clip at its eased pace — never carried there in a step, which
  would throw what lies on them —, then on the clip, each step put up as one by what the world's
  ground asks over the floor the clip was made on — the plane through its model's origin, which
  its page sends with each pose while it rises (`RAGDOLL_POSE`'s `ground`). A part the clip holds
  on or under that floor asks the world's ground's height over it, whatever depth its capsule
  reaches under it: a fitted capsule is fatter than the body a clip is made for, and where the clip
  plants a hand, kneels or lies, it reaches under that floor, where the clip's author put it. On a
  dynamic body that does not give way (below) — a car's bonnet, a heavy crate —, the pose is
  raised clear of it by its capsules, as it cannot push it. A part over that floor asks what lies
  under it. On flat ground with its model on it the pose is
  raised by none — the clip plays where its author put it —; over a mat's raised top, by its height
  over the model's floor; its model set low — the slop a body at rest sinks into what it lies on
  (`penetrationSlop`, 5 mm by default), which its first pose rises out of —, by that depth. Put
  up so — a change of place, never a speed: what lies on them is pushed out of them, never
  thrown —, they are let down again as they would
  fall, from rest — what bore them taken away, they come down onto what is left, the clip held
  still or not; held still, raised or not, their ground is read again only once what bears them
  moves, wakes or goes, a static body or height field changes or up turns, or, of what their parts
  stop on and does not give way (below), a body is added or a kinematic body — a platform, a lift,
  a door, another ragdoll its animation moves — moves within their reach — the box their bodies
  fill, down to where the clip holds them —, which they rise on as it comes under them, so a clip
  paused in a get-up costs no cast while nothing that stands still changes and nothing they stop
  on comes about it; another ragdoll put or made there at once, standing still, they meet as their
  targets next move —, and it is drawn from them, blend and clip: what is drawn
  is what the physics holds, and no part goes under the ground it stands over deeper than its clip
  holds it under its own floor — a mat's raised top, a slope, a kerb a hand is carried onto from
  beside it, a thin mat a part comes down through in a step, which it is set on as on anything it
  stood over —; a wall it is carried into, and what lies over it pressed up into from under it, it
  passes into as any kinematic body does. Its ground is what does not give way — static,
  kinematic, or heavier than the body —: a ball or a light box under a hand is pushed aside, never
  stood on; a side a part is carried into is stood on by its top, met within the part's own
  height, or by what lies on that top, however high (no room, below) — taller, it is a wall's —;
  what lies over a part — a table's underside, a bed's rail, a bench's slat, a shelf, a car's
  floor: what the part, rising
  from where it stands up to where its sweep met it, meets from outside, or what the animation
  presses it up into from under it, its lowest point under it, each face of a body judged alone —
  is none of it, whether the sweep started in it or came down on it: a body getting up under or
  against one stays under it — a hand leaning on a table's leg, a part carried under an edge or
  into a wall under a shelf —, set on its top only where it has no room under it. No room: set on
  ground it is carried onto, a part would stand in what lies over it — a mat on a kerb, a tread on
  its riser, over a hand carried into the side under its edge, which set on the kerb's rounded edge
  would stand in it —; what leaves it no room under it bears it, on its top — mats stacked there,
  the highest. Ground seen from above alone — a mesh's or a height field's, crossed from below —
  and a block set around a part stay its ground. On uneven ground the pose is raised whole: across
  a stair step its parts over the lower tread float by about the step's height. Made again
  meanwhile (`setAsset`), it blends on from where its new
  bodies stand, raised as the old ones stood — never raised by that lift once more —, its ease
  going on from where it was, never begun again from rest — the clip's
  pose its blend had taken in by then held at that frame's, so the clip's own motion shows that
  much less until the blend ends —; given back to
  the animation meanwhile (`recover`, a mode set), its bodies are put
  on its pose at once, still; then `'active'` again, `'gotUp'`. With no clip for that side it rises
  by its own muscles where it lies (`act('rise')`, **On the ground** below), no blend: on its feet,
  it is let go of, its model set where it stands, facing as it does, `'gotUp'`; lain back too weak,
  it rests — asleep if nothing stirs it — and tries again after `tuning.getUp.wait`, doubled for
  each try lain back in a row (stirred meanwhile, after its plain wait); a body with no two arms to
  push on rises by the blend into its animation, as with a clip. A rise its page asks
  (`act('rise')`) is the get-up's own, ended and told as one — asked of a body on its feet, it lasts
  until the body has been down and is up again: no `'gotUp'` for a body that never fell. _Stagger_: a hit makes the struck
  part and those below it yield, the balance stepping to catch the push; a moving body or vehicle
  striking a part is one once its blow would move what it struck at `tuning.stagger.struck` of a
  full yield's `tuning.stagger.speed` — a quarter: 0.5 m/s on an adult — (the static scene a
  fall lands on strikes nothing). A
  `'limp'` ragdoll runs the fall's alone (brace, protect head, writhe, windmill, over wall).
  _Teeter_: at a drop deeper than `tuning.teeter.drop`, no step lands past the edge; its weight
  past its feet, it is held back leaning away, arms out, until it steadies, its weight comes back
  behind the edge, or it goes over; a step along the edge is still taken.
  _Over wall_: its balance lost against a wall between its knees and its chest, it goes over, trunk
  bent across the top, legs lifted after, carried no faster than it came. _Windmill_: a fall with
  more than 1.15 times a standing fall's time before the chest lands (√(2h/g), h the chest's
  height: some 0.6 s for an adult), or held at an edge, the arms circle in the plane it tips in —
  about the axis across its trunk it turns about; at an edge, the one it would tip over it about, to
  its front or to its side —, the way it turns, from where they are, coming up to speed and through
  rest to turn back, taking its spin; circling across its body (about its front) the second arm
  runs half a turn behind the first, so the two never meet. Asked — none of it by default; a
  person's `right` some 4, `legs` 0.5, `tuck` 0.6, `trunkTwist` 0.7, as the rows `highFall`,
  `catRight` and `smartFall` set them —, in the air its trunk is turned upright
  too — the arms asked `tuning.windmill.right` rad/s of turn per radian it tilts, the other way —,
  its legs pedal with them about its hips (`legs` of their rate, as `act('pedal')` pedals) and its
  hips and knees fold `tuck` while it tilts a quarter turn, straight again as it comes upright.
  Where that turn lies more than 20° off the plane its arms circle in — let go on its side —, it
  first twists about its length as a falling cat does, cycle after cycle (`trunkTwist`, `twistTime`,
  `apart`): its upper body turned against its hips through its spine with its hands in at its
  chest and its legs apart, then turned back with its arms out and its legs together — each cycle
  turns the whole body its way about its length —, until it can circle and fold in that plane:
  its own limbs turn it, its whole turning what it was let go with, so what it rights depends on
  how long it falls (`catRight`: on its side, trained, from a height a landing on its feet takes,
  righted, landed and standing; `highFall`: four heights, pitching at 1.2 rad/s, its trunk some
  0.3 rad nearer upright as it lands than a body circling nothing). _Its reactions as one_: `tuning.fall.reactions` scales the brace, the
  head's guard, the windmill and its legs, the writhe and the fall's muscle together, each reflex's
  own strength on top — 0 a dead fall, slack; 1, the default, each as strong as its own (the row
  `fallReaction`; read as a strength or the tuning changes, never at a step). What
  a body holds — an object jointed to a part, a weapon — is never its ground, its edge or its wall. The balance's feet stand on ground alone: a sole's end
  with nothing under it carries no weight, so a body pushed past a ledge loses its balance there;
  its hips bend its trunk no faster than `tuning.balance.hipSpeed`, `tuning.balance.hipSide` as
  far to its side and `tuning.balance.hipBack` as far back as forward, its legs reach their ankles
  within `tuning.balance.legReach` of their length; in a world with no gravity
  there is no balance to keep and the pose alone is held.
- **A trained landing** (`ragdollRoll.cpp`, law 16 of `ragdollReflexes.h`; `tuning.roll.skill`
  over 0, an `'active'` body with its balance on and two legs — at 0, the default, none of it
  runs, nor in a dead fall, `fall.reactions` 0; its legs' and curl's muscle as strong as it reacts). Falling, it reads from its chest's predicted impact
  (the brace's own cast, made for it when no other reflex asks it; none for a body on its feet)
  the speed it will land at and how it takes the ground: on its feet while its legs, pushing at
  most `brake` times its weight, stop it within `absorb` of a leg and it runs slower than `run`
  along the ground — a drop of absorb × (brake − 1), 1 m on an adult —; rolling out of it up to
  `up` (some 8 m/s, a drop of 3.5 m); past that its arms and legs meet the ground together, its
  windmill turning its trunk level rather than upright, its chin tucked, and it rolls with the
  impact and stays down (`absorb` and `up` as `skill` of a trained person's). Feet first, its arms
  circle on through the impact rather than brace — what they took of its turning they keep — and
  `ready` before it its legs come down under it however it takes the ground, its knees bent as its
  stance's (`balance.legReach`, some 23°) and its soles under its centre of mass: on straight ones
  the ground would stop it at once, ahead of it throw it back off them. Down on a sole — on a
  surface at the impact's
  height or under it, not one hanging beside a wall, a table or a ledge its chest's path meets —,
  upright — within `upright` (some 30°) for its feet, 60° to roll —: on its feet it stands again at once, its holds carrying each part on as it moves, its knees and hips giving at the speed it came down at, braked at its legs'
  strongest push past its weight, then rising over `rise`, no faster than that push lifts it
  (as any landing's legs give way); past them it rolls along its way (its front with none)
  over the shoulder on that side — curled (`act('curl')`'s fold, its chin to its chest), its trunk
  turned `twist` about its length that shoulder forward, its hands to the ground —, the turn its
  momentum makes over its round back the ground's alone, and once round past half a turn,
  upright again on a sole, it rises from where its pelvis is; past `time`, or stilled first, it
  lies. The rows `landRoll` (a height, moving on 1 leg a second: rolls and stands) and `smartFall`
  (one and a half heights, let go tilted forward: rights itself, lands, rolls and stands; from four
  it meets the ground with its hands and stays down). A row's drop may let it go tilted (`tilt`
  radians toward `toward`), turning (`spin` rad/s that way) or moving on (`run` legs a second):
  tilted or turning, its balance is lost as it leaves, its clip upright.
- **On its feet** (`ragdollActsStand.cpp`, law 10 of `ragdollActs.h`; acts of an `'active'`
  ragdoll on its feet, through the balance's own stance and steps — no clip, no second stepper).
  They read what the balance read at its last step — its capture point, on a moving floor or under
  a push as it reads it; the support each sole gives —, are asked after every other act (reading
  what those leave of its legs), take what each starts from as it first stands asked, and ask
  nothing off its feet or of a body with no two legs; several at once combine whatever their
  order (the points they bring its weight over by their shares, a leg held up as far as the most
  asks, their steps' multiples multiplied).
  `act('oneLeg', { side })`: on the leg named (with none, the one its weight is over), its weight
  brought over that foot first — the other lifts once its capture point stands over it, some
  half a second on —, the other held up (`tuning.oneLeg.hip` at the hip, `knee` at the knee: its
  foot a quarter of a leg up behind) and its arms spread (`arms`); a light shove is taken by its
  ankle and hips, a harder one steps the foot in the air down, lifted again once it is steady; let
  go of, the foot comes down and stands. `act('hop', { side, toward })`: again and again while
  held, on both feet or on the one named, the other held up — crouched `tuning.hop.depth` over
  `crouch` and on till it rests in its crouch (its weight brings it down no faster than a fall),
  its legs straightened against the ground at a constant push that would take it off at
  √(2·g·`height`) — no higher than `tuning.fall.land` —, no faster than their strongest push past
  its weight gives over that crouch (`tuning.roll.brake` times its weight under standard gravity
  as its strength and its weaker leg's leave it, less its weight where it stands: a weak or hurt
  body hops lower, one on the Moon as hard as on Earth, one whose legs carry
  no more than its weight not at all), led along its way at the pace `reach` over its flight
  asks; it leaves the ground at the speed its legs gave it — nothing pushes it from outside — and
  through its centre (what its holds turned it by about its centre while its soles bore it taken
  back as it leaves, as far as its soles reach),
  and its balance waits its flight out, never reading it as a fall; its feet kept where they left the ground under it,
  drawn up `tuck` at the top and let down to land under its capture point; landed, its knees give
  as a landing on its feet's do (braked at its legs' strongest push from the speed it came down
  at, rising over `tuning.roll.rise`), and once risen it hops again.
  `act('staggerWalk', { toward })`: walks along its way with no clip — its capture point led
  `tuning.gait.lead` ahead of its centre of mass, past its feet, its steps catching it, drawn
  along: a walk is a fall its steps catch —, upright (its trunk takes none of its momentum, its
  feet alone answer), its gait the numbers of `tuning.gait`: `swing` (its steps' time, a multiple of `step.time`'s),
  `lift` (its feet's, of `step.lift`'s), `base` (how far apart its feet land), `sway` (its weight
  across its way, on `sway.period`), `irregular` (each step's lead and time at random), `slow`
  (late corrections), `bow` (its trunk); on a leg weaker than the other — by what its acts leave of
  its strength, `act('injuredLeg')` — it limps, its stance on that leg short. A drunk's gait is the
  defaults; rows carry the others' numbers as their params, set on its tuning before the act
  (`staggerWalk`, `exhaustedWalk`), and a row asks other acts along with it, each taking the row's
  params it names (its `with`): `exhaustedWalk` asks `fatigue`, `limpWalk` `injuredLeg`. To a point
  (`at`, `object`) it is led no farther than the point, and stops there. `act('beam')`: its steps
  land in line, its arms spread (`tuning.beam.arms`), its feet brought one after the other onto the
  line along its front under where its ankles' middle stood as it was asked, heel to toe; its
  support is what stands under its soles' rims — a cast to either side of a foot's end, four
  about a calf's round end, through the static scene on static ground, made only while it is asked
  and as a sole comes down somewhere new or what stands still changes (on a floor that moves, each
  step it is awake): on a beam narrower than its soles it holds its weight over what is there, never over the
  air beside it —; a light shove across is taken on the beam, a step to its side kept on it by the
  teeter, its arms circling (`windmill`), and past what that holds it goes over the side.
- **Under its feet** (`ragdollGround.cpp`, law 14 of `ragdollReflexes.h`; an `'active'` ragdoll's
  balance, no act asked). Each planted sole knows what it stands on — the body, its friction there
  (a height field's quad's material's), its normal, whether it moves — from the cast that planted
  it, the proof of its ground (over a square twice as wide as the way its end goes, at its sole's
  speed there, in the world steps the proof casts, a span at least, as far as its sole's cast
  reaches: an end moving on faster still is looked for by its sole's one cast at each step, and
  proved once a proof reaches it; one that failed is tried again as soon as its end, slowing, asks
  a narrower one), or the cast that looked for it anew as the sole moved on or what stands still
  changed, no cast more; a friction changed (a material, `act('friction')`) is read
  anew, no ground looked for. _Grip_: the ground's force on the body — its weight held up and the
  balance's push — leans off each planted sole's ground's normal no further than their contact's
  friction (whatever share of it a sole bears, that share leans as the whole), the sole's friction
  as its body has it and the ground's met as the world meets two bodies (their mean); past it the
  sole slides, bearing its share as the pressure stands between two planted soles, the ground
  giving the body that friction alone and the leg's push past it
  throwing the foot over the ground (the body's mass over the leg's) until friction stops it: on ice
  (a floor of 0.03, its contact 0.12) a shove a plain floor (0.45) holds slides its feet, on a slope
  steeper than its grip (tan θ past μ) its soles go down it. What the body pushes itself by — its
  balance's push, a dodge, a flail on its feet — is that ground's reaction: a force on each part
  it moves by its mass, never a speed written, one budget a step the stance draws on first, no
  harder than its planted legs push together (`tuning.roll.brake` times its weight under standard
  gravity as its strength and its weaker leg leave it) nor, an act's, than their grip holds, its
  opposite pressed into what gives under its soles (a bed, a crate), nothing on still ground. Once a sole slides it is wary of its
  footing over its reaction, and calm again over `tuning.slip.calm`: `crouch` lower, its arms
  spread `arms`, its steps `quick` as long and `lift` as high, each landed no farther across from
  its centre of mass than its grip lets a leg lean (μ·h, h that centre's height): short quick
  steps, and past what they catch, it falls (the rows `iceSlip`, `slopeAndStep`). _A floor that
  moves_ — a sole planted on a body that is not static, a kinematic deck, a vehicle, a crate —
  carries its plant, its turn and the step on its way at the floor's velocity under it (cast for at
  each step it is awake, no ground proved; asleep, nothing cast), and the balance is kept in the
  frame of what it stands on — each sole's floor counted by what that sole bears, still ground as
  none, so a foot set on a platform carries it only as its weight goes there —: its capture point
  from its velocity over that frame, the frame's acceleration felt at once, step to step, and leaned into
  as a steady push is, no further than `tuning.lean.into` — past it, it steps; past its grip, its
  feet slide —: a floor's steady speed asks nothing (the row `movingFloor`: a deck gathering
  1.2 legs a second each second to 2 legs a second). _A slope_: a planted foot lies on the ground
  under it, turned from the animation's upright onto the ground's normal as far as its ankle
  joint's own limits let it turn on its calf; a step up lands on what its sole's far end stands on
  as high or higher (looked for as its ankle's ground was, the teeter's cast there reused): a
  kerb, a stair, a slope (the row `stepUp`), and over a lip narrower than its sole the step goes on
  level, to be stopped by it. _A foot caught_: a swinging foot behind its aim along its step by
  `tuning.trip.lag`, its ankle going on along it no more — one that lags as it goes casts nothing — is
  held back by what of the scene stands in its way along the path its step aims it on, which
  climbs what it steps onto — felt for once a swing, by a cast from its ankle to its aim's toes;
  its own other leg, a slope or a kerb it steps onto are no obstacle — is caught, as a person who
  did not see what was there: it comes down where it was stopped over
  `lower`, and the other leg answers at once, its step `quick` as long, its foot lifted `lift`
  times as high, risen early as over a kerb before it is carried on; over what caught the other
  it recovers, and caught
  again, out of reach or of steps, it falls forward, bracing (the row `tripLow`: a lip 0.055 of its
  height, 0.1 m on the test humanoid, over the 0.07 m a step lifts its foot and under the 0.13 m
  its answer lifts it). On still, level ground that holds its soles, with nothing in a step's way,
  none of it changes the stance by a bit nor casts once more.
- **By its hands** (`ragdollActsHang.cpp`, law 11 of `ragdollActs.h`; acts of a person's body, its
  hands the grab's own grips — no second grip —, its limbs posed by their muscles at what a
  person's give, never carried by a hold; the rows start `'hanging'`: stood under a bar or a
  platform's edge it takes hold overhead, a hand under each shoulder, and once both grip the ground
  goes `RAGDOLL_STAGING.start.hangDrop` of its height lower. Their scenes measure from its soles —
  the point `measures.stand` under its root part —: a bar (`needs` `'bar'`) across its way `up`
  heights above them and `front` heights ahead, the row's param `at`; a ladder (`'ladder'`) of
  `rungs` rungs `width` heights wide, the k-th's top k `spacing` heights above them, their line
  `front` heights ahead, its foot the row's param `at`). `act('dangle', { value })`: hanging by
  its grips from what
  holds them — a bar, a hook, a moving carrier it was asked to grab on (`grab(point, { object })`:
  its grips go with it, and it swings as a pendulum of its own build under the carrier's
  accelerations and a shove) —, every part but the arms it hangs by at `tuning.dangle.tone` of its
  muscle (0 limp, 2 tense), it stills its swing as a person does: its legs drawn up (`hips`,
  `knees`) while its centre comes down its swing — read in the carrier's frame, gravity less the
  carrier's acceleration — and let down while it rises, a pendulum lengthened at its bottom and
  shortened at its ends giving up its swing each half (the opposite of pumping a swing), less for
  a swing under `swing`; `value` seconds its legs kick (the `pedal` law, fading) once its feet have
  left the ground. Unlike `holdBar` (a bar taken from its feet, which still bear it) and
  `hangWrists` (hauled up by ropes, passive), it hangs by its own hands and works against its
  swing. `act('mantle', { side })`: hanging by both hands from a ledge — asked, or come to hang
  anew while asked —, its hands' pull brought from the page's to whole over `tuning.mantle.pull`
  (a pull-up's 1 to 2 s), its arms pulling by the grab's own pull law (`tuning.grab.hang`: 8 as
  made, which stops short at the elbows; the row `ledgeHang` sets a person's 12, who does a few
  pull-ups), its chest up to its hands; the ledge then found from the line of its two grips —
  the edge they hold — by a cast down onto the top `reach` across it, the way the body faces
  first, else the other (a bar has none either way: it gives up); its shoulders pressed over its
  hands over `press`, its trunk leant `lean` over the edge, the leg named (the right with none) set
  on the top `reach` in, knee over the edge, then the other; both soles on the top and its centre
  of mass past the edge, it lets go (`'released'`) and stands up there from the crouch it is in,
  as out of a roll, its model left where it was. Too weak for it (its `strength`, its acts' share
  of its muscles) it rises short; its shoulders and its lower sole come no further up for `give`,
  it gives up and hangs, its hands' pull the page's again. Every grip (`tuning.grip`) holds
  whatever it grips as made; with `load` set, it opens once its pull times `load` passes its weight
  (a person's 0.9: a hand holds a little past its weight) — and past the page's `strength` when
  set — as its body's strength leaves it (its acts' share of its muscles, its arm's own: hurt, worn out,
  knocked out — limp too — it holds the less), times what is left of that hand's endurance, which
  tires once `tire` is set (0 as made: its hands never tire, and a body hanging at rest sleeps):
  drained by r·(f − f₀) / (1 − f₀) a second — r `tire`, f its pull times `load` over its weight,
  f₀ `light` — and rested over `rest` bearing little or gripping nothing. A person's `tire` is some
  0.03 (with a person's `load`): half its strength held some 40 s, by both hands some 50 s, by one some 3 s; a light hold —
  its feet on the ground, a crate in its hands — never tires; past what it holds, a hand opens
  (`'released'`), the other bears it all and gives the faster, and it falls (the row
  `gripFatigue`: a person's `load`, `tire` 0.2). A body whose hand drains does not sleep: it tires.
  `act('ladder', { at, value })`: the ladder's foot at `at`, under its lowest rung's middle, its
  rungs found up from there by two casts each (up to a rung's bottom, down onto its top) as
  the climb needs them, while it is asked alone. On its feet, asked up, its hands take the highest
  rung within `tuning.ladder.reach` over its shoulders, `apart` apart (not both gripping within
  three moves' time and six reactions, it lets go and takes to it no more till asked anew), and
  once both grip it leaves its feet for its hands (its balance never lost); then one limb at a time, `pace` after the last began (some 0.3 m/s up
  at 0.5 s and a speed of 1), each only while the other three hold — a hand its grip, a foot its
  rung — in turn (up: right hand, left foot, left hand, right foot; from the ground its left foot
  first, its hands already on the highest rung they reach), of each pair the lower going over the
  other up, the higher under it down, its hands as many rungs over its feet as it took to the ladder
  with: up it stops at the top, its hands on the top rung; down on the ground with both feet it lets
  go and stands. A foot on its way goes along its way as far as its ankle has come: to `lift` over
  its rung behind the rungs (clear of them by its sole's reach and `lift` more), then over it, then
  onto it once `over` of its move's time is gone, the ball of its foot on the rung; its hips are
  held `stand` of its leg over its feet and `close` behind the rungs, its legs, the one on its way
  as well, at what a leg bearing `strength` of its weight gives — a foot come over the other pushes
  it up. A foot stands on its rung while its sole is on that height and its ankle near its place —
  on the ground near where it stood, its sole on that height or under it, however far pressed in —,
  read with no cast. A rung broken or missing: the limb that loses its hold reaches for it again,
  and finding none in three moves' time and six reactions, the rung is there if another limb holds
  it (the limb takes the one under), else it is struck from the ladder and the limb takes the one
  under: it hangs by its hands while its feet search. While it climbs its hands are the ladder's;
  let go of, or off the ladder, it lets go of the rungs its hands took.
- **With an object in its hands** (`ragdollActsObjects.cpp`, law 12 of `ragdollActs.h`; acts of
  a person's body through the grab's own grips — no second grip, no second carry —). What a hand
  grips fast it carries: it passes through the whole ragdoll as an attached object does, its
  weight counted in the balance as far as the grips bear it — their pull up summed, a grip pressing
  it onto its stand bearing less than none —, and that weight borne at each hand by its arm's
  shoulder and elbow, each joint's muscle what gives the weight's torque about it, no more than
  the page's and as its strength leaves it — on its feet given ahead of their motors as its
  trunk's is, what is welded to its hands too, an even share each: its arms do not sink to load
  their motors —: past what its arms give, they sink with the load. A
  grip an act takes to bear a load — `carry`, `pushPull`, `catch`, `carryBody`, `grabAndThrow`,
  `holdHands` — holds a free body fast whatever it weighs — a crate heavier than the body too —:
  its arms' strength says what of it moves, and it never counts as hanging. A page's `grab`, and
  the hang, ledge and ladder grips, hold fast only a free body no heavier than the ragdoll; from a
  heavier one the body hangs (`'hanging'`). What its held hands' grips bear across up while it pushes, pulls,
  throws, catches or swings is felt on its trunk — a hand its joints alone drive passes it on
  through them —, and its balance leans into what of it comes from without as into any push: of
  a body of mass m its balance weighs L of, (1 − L/m) of the pull — what its hands hold in the
  air, counted whole, is moved from within. `act('carry', { object, value })`:
  out of reach it walks to the object; its hands taken to its sides `tuning.carry.hold` of its
  height under its top, it comes down to them
  — from a crouch, its trunk near upright, for one past `tuning.carry.heavy` of its mass, stooped
  for a lighter one, no deeper than `squat` nor more stooped than `stoop` —, and once both grip,
  however apart they closed, it rises over `lift` with it, held before its trunk `gap` off it at
  `value` heights over its soles; it walks with it as `'staggerWalk'` asked beside it walks it; at
  a height of 0 it lets it down where it stands and lets go once its grips bear under a quarter of
  its weight; too heavy — its grips bearing what its arms give at most while the object lags its
  rise by `lag` —, it strains `strain` seconds and lets go; let go of, it drops it. `act('pushPull', { object,
value })`: its hands on the object's near face — at its chest's height to push, at its top to
  pull —, come down to them as to a carry, stepped on in while either is out of its hand's reach
  (a face low enough, its arms reach down to it no further from `carry.walk` arms off it) as near as
  `carry.near` of that and never back, it walks it along at `value` legs a second — away from
  itself, or back toward itself below 0 —, its capture point led less far as what its grips bear
  nears `tuning.pushPull.strength` of its weight: a heavier or rougher crate is leaned into
  further, in shorter steps, and one it cannot move is strained on, its feet sliding only past
  their grip (law 14). `act('throwObject', { at | toward | object, side })`, over by itself: what
  its hands hold, one-handed overarm for one of `tuning.throwing.oneHand` of its mass or less (the
  other hand let go), else a two-handed heave; drawn back `draw` over `windUp`, its trunk turned
  `twist` back and its weight `lean` back, then driven by its joints alone, a whip from the body
  out — its hips, trunk and weight first, its shoulder, then its elbow, then its wrist snapped along
  the throw —, no hold on its arm, its muscles at `tone` of the page's as strong as its body is:
  what its joints give the object is all its speed — some 10 m/s for 1 kg, 5 for 10 kg —; let go
  once it goes as fast as the ballistic path to the point at `arc` (or steeper) asks, else once its
  wrist is past its release point — too heavy, it falls short —, followed through over `follow`;
  what it carried it does not take up again; thrown before its lift is over, it goes on standing up
  from it at its lift's pace, never at once. `act('catchObject', { object })`: it reads the flying
  object's path under gravity — no search, the act names it — anew only once it leaves the path it
  was read on, and off it meets it where it is while it stands within reach before its shoulders —
  what strikes its chest its hands go to —; a reaction after it is asked (`tuning.body.reaction`)
  its hands are swept at the
  arm's speed, as an aim sweeps them, to where it first comes within `tuning.catching.reach` of its
  shoulders, `inside` of a hand's radius within it; each hand closes on it as it touches however
  fast they meet, holding what its hand holds (`tuning.grip`; the row `catchObject` sets a
  person's `load`), and gives with it `give` toward its chest over `absorb`; its momentum is felt on
  the trunk — a step back, or knocked over —, and a strain past its grips drops it.
  `act('swing', { at | toward | object, side })`, over by itself: what a hand holds — by its grip,
  or jointed by the page — swung on an arc about its shoulder through the point, tilted
  `tuning.swing.tilt` from level (0 a bat, π/2 a sword's chop), drawn back `back` over `windUp`,
  its trunk turned `twist` back, then driven through by its joints alone as a throw is, its arm at
  `tuning.strike.tone` toward its arc a quarter turn ahead of its wrist, on through `through` at the
  most, its weight `strike.lean` behind the blow, and back over `recover`; a blow that lands — its
  wrist slowed under half the fastest it went — stops it, yields its arm by `give`, and jars what
  holds the weapon: a grip, past what its hand holds, opens. Their rows' scenes: a crate (`needs` `'crate'`: a cube `size` heights wide, `mass` of the
  body's own, `ahead` legs before its soles' front, on a stand `high` heights tall), a row starting
  `'carrying'` (its crate taken up by `act('carry')` first), and the stimulus `'throw'` (its object
  thrown at its chest at `speed` legs a second across the ground). A body that holds nothing pays
  nothing for the carry.
- **By a wall** (`ragdollActsWall.cpp`, law 13 of `ragdollActs.h`; acts of an `'active'` person's
  body on its feet, its muscles against the wall and the ground, no push of its own). Its wall is
  found by the over-wall reflex's own cast, along its centre's velocity from its chest, only while
  it is asked and driven across the ground faster than `tuning.wallSlide.driven` — once as it is driven,
  again once it has gone its reach on: a stagger casts once or twice, a body standing still none.
  `act('wallSlide')`: driven back, a wall within `tuning.wallSlide.reach` behind it — its chin
  tucked `chin` and its neck borne as it comes, its head held on its neck: a head that reaches
  further behind it than its back meets the wall first, at the speed the body comes at it —; once
  its back touches it, it gives its balance up to the wall and, off its feet, holds its trunk
  along it (`tone`), each joint of it bearing the weight above it — held at its muscle's own rate
  alone, a spine is softer than that weight on its lever and folds forward off the wall —, its
  head bowed `chin` off it, while its seat (its pelvis, or its thighs where they reach lower)
  comes down the wall from where it met it to its soles' ground over `time`, each leg folded whole
  as the chain its upright back on the wall and its sole on the ground close asks, whatever share
  the act has come to as it meets the wall — its legs give from where they stand: never
  straightened under it nor pushing it back up, its hip no lower than its leg reaches at its
  knee's stop with its ankle where it stands, its pelvis upright over its thigh so that its hip
  comes down with its knee, those folds added to its animation's pose of the leg on its pelvis as
  it stands: where the animation bends its leg or its pelvis tilts, its leg is asked further than
  the chain closes; its soles not held where they stand: as its knees fold, its shins may
  draw them back toward the wall; its soles too near the wall for a seat, its knees go to their
  stop and its legs, struts, slide its soles out as far as their friction lets: where they slide
  it comes on down, where they hold it stays crouched against the wall, no seat promised where its
  soles cannot come out —, at the muscle that carries `give` of its weight on each leg: they give,
  and it slides down as far as the friction of its back on the wall and its soles on the ground
  lets it — sat, its hips folded no further than `hips` and its knees than `knees`; laid down off
  the wall, its trunk tilted past `tuning.balance.upright`, its legs fold toward those —, fallen
  there while it is asked: sat, crouched on its legs against the wall, or tipped off it, no seat
  promised.
  `act('wallPush')`: driven toward a wall within `tuning.wallPush.reach` arms ahead, a reaction
  later (`tuning.body.reaction`) each free hand reaches its whole arm toward it, each joint no
  stronger than `strength` of its weight on its bone: short of the wall its arms reach out; on it,
  no hold on its arms — their muscles alone push —, the wall stops its hands, its elbows give under what its body brings on and, it stopped,
  straighten and push it back over its feet — while a hand or a forearm touches the wall, where it
  touches stands in its support as its soles do: its capture point between its soles and its hands
  is no catch, the ground's force passing within its soles alone —, and it lets the wall go. Met at v faster than its arms stop it over
  `give` (v² > 2·a·`give`, a its arms' `strength` of g each), it takes the wall on its forearms, its
  guard up and its head turned `turn` away: the rows `wallSlide` (a wall a third of a leg behind
  it, a shove back) and `wallPush` (three quarters of a leg ahead, a shove forward). A scene's
  wall (`needs` `'wall'`) stands behind the body for a negative `ahead`, and never nearer the
  body's place than its capsules reach that way as it is staged, past `tuning.body.touchGap`: no
  wall is set in the body it is staged for, nor on it — a head deeper behind its place than its
  row's wall, the wall stands that much farther.
- **On the ground** (`ragdollRise.cpp`, `ragdollCrawl.cpp`, law 14 of `ragdollActs.h`; acts of a
  person's body lying, a reaction after its fall landed, through its joints' motors alone — each
  no stronger than its share of the body's weight on its bone's length — and what its hands, knees
  and feet press on the ground: no hold, no lift, no push of its own; not at rest while it moves).
  `act('rise', { side })`, an `'active'` body's: over onto its front toward `side` (none named, its
  lower side) — its trunk turned `tuning.rise.twist`, the other knee drawn up across with its hip
  straight, its heel pressed into the ground lifting that side, the other hand laid on the ground
  past its far shoulder: what turns it over is what its limbs press on the ground —, till its front
  is within `prone` of straight down; up on its arms, its hands `hand` ahead of its shoulders,
  pressing them to one height — lying rolled toward a side, the lower one's arm presses it up, the
  higher one's lets its own down, its hand brought from behind that shoulder over the ground, never
  swept along it, where an arm stretched back would lever that shoulder up and roll the body on onto
  its lower side: its trunk comes up square across the ground —, till they stand `arms` up; its
  knees under it (`kneel`), each thigh hung plumb from its hip, till its pelvis stands `hips` up,
  its hips over its knees — a knee on the ground holds up no weight ahead of it — and both its soles
  on the ground under them: then, on all fours, its balance takes it from the pose it is in — its
  trunk leaning as it leans, the hands it stands on bearing with its soles while they stay on the
  ground, till its weight stands over them — and brings its trunk up with its pelvis, over `pace` at
  least and no faster than its legs' whole push lifts it. A leg with no foot has no sole: a body on
  one holds on all fours till `give` lays it back, and never leaves the ground. Each move eases in
  over `pace` — a whole rise some 2 to 4 s —, each limb's joints bearing `strength` of its weight; a
  move not through within `give` lays it back, too weak — weakened (`'health'`, `'fatigue'`), it
  rises slower, or not. Face down it skips the turn. On a slope its moves are about the world's up,
  its hands and knees holding what their friction holds, each sole read on the ground under it,
  whatever its height: face down, its head unguarded, down a slope or across one, its balance takes
  it off all fours, and may lose it from there, at that very step or on the steps that follow;
  against a wall, a limb the wall stops comes no further and it lies back. It is what `getUp` does
  with no clip for the side it lies on — and asked by the page, what it does whatever the clips.
  `act('crawl', { toward })`, an `'active'` body's, as a rise is: turned onto its front first, then
  stroke after stroke of `tuning.crawl.cadence`, each side in turn: for `reaching` of it an arm
  reaches `reach` of its length from its shoulder — between where its head lies and its way, so it
  turns toward a way aside as it goes — while the other side's knee is drawn up `knee` and out
  `out`; then the hand, pressed on the ground, pulls back under its shoulder as the knee pushes
  back, each joint bearing `strength` of its weight; its trunk held low, a few tenths of a metre a
  second; a limb an injury spares (`'injuredArm'`, `'injuredLeg'`) drags; let go of, it lies where
  it is. The rows `riseUnaided` (knocked down, its get-up off) and `crawl` (from lying).
- **With another body** (`ragdollActsBodies.cpp`, law 15 of `ragdollActs.h`; acts of a person's
  body about another ragdoll's part — `object: other.part('hand', -1)` —, through the grab's own
  grips: a hand on another ragdoll's part holds it by a point joint, one joint between the two
  bodies whichever closed it, weighed in its balance as a load from its first grip and leaned into,
  across the ground, as any steady push; the other answers what reaches it through that joint by
  its own laws; the other's part is a load, never a weapon it swings). `act('carried', { value })`:
  borne by what carries it, `value` how awake (0 limp, 1 holding on) — borne while what bears it
  holds it up past half its weight and is another's hand gripping it, a joint of the page's on its
  trunk, or moves it faster than `tuning.carried.moving` (a stretcher, a cart); lifted off its feet
  so, it leaves them, no balance lost, and borne it fights for no
  balance, neither lands nor braces, and is `'carried'`, never `'fallen'`. Limp, each joint holds
  the turn it hangs in at `limp` of its muscle: its head and limbs swing with each step, damped;
  awake, it holds its trunk and head (`tone`), gathers its hips and knees (`hips`, `knees`) and,
  held by another's hand, takes that one's far shoulder with its nearer hand and draws itself in
  (`hug` of its grip's pull), its free hand on its chest. Set down — nothing bearing it — it lies
  as it falls, or, awake past `stand` and set on its feet, stands there by the balance's own
  hand-over to standing; held, it does not get up. `act('holdHands', { object, side })`: a reaction
  after it is asked on its feet, its hand — `side`, else the one on that part's side — takes the
  part and holds it, its wrist held toward it `tuning.holdHands.reach` of its arm from its
  shoulder at `tone` of its arm's muscle and no hold: pulled further, the arm gives as an arm does,
  and both bodies feel the pull; a partner falling hangs on it as far as its footing holds, and it
  lets go only past what its hand holds (`tuning.grip.load`; the default hands never open by load).
  `act('carryBody', { object, value })`: the
  part names the hold — a hand or forearm its wrists, a foot or calf its ankles, its pelvis or a
  thigh up in its arms (under its back and its nearer knee), else under its arms —; out of reach it
  walks there, each hand takes the handle on its side as they lie when it first comes, kept, and it
  comes down to them as to a carry's object, as low as `tuning.carry.squat` and `stoop` let it (the
  row's person squats full, 0.55 legs and 1.3 rad). Both gripping, it lifts the other in its arms
  if it weighs no more than `tuning.carryBody.lift` of its own mass as its strength leaves it — up
  by its legs and back over `carry.lift`, its arms drawing it in at `pull` of their grips' pull;
  straining as a carry's lift strains — its grips bearing what its arms bear while the other drops
  further under its chest —, its rise waits, and past `carry.strain` it takes it under the arms;
  risen, it carries it ahead at `value` legs a second —; else it drags it, bowed `bow` over its
  hands, walking backwards at `value` as `pushPull` walks a crate. A grip given, it takes it again. `act('grabAndThrow', { object, side })`,
  over by itself: a reaction after it is asked it walks within reach of the other's chest — on in
  while either handle is out of its hand's reach — and,
  within `tuning.grabThrow.seize`, takes its collar (its chest at its neck) with the hand of `side`
  (the right with none) and its belt (its pelvis) with the other; over `throwing.windUp` its arms
  draw it in by `pull` of their grips' pull as its trunk turns `throwing.twist` back and its weight
  `throwing.lean` back — the other drawn off its support —; then over `drive` its trunk turns
  through toward its side and its weight goes along the throw, its steps following, its wrists
  held where they closed at `throwing.tone` of its arms' muscle, carrying the other round; it lets
  go once, past `releaseFrom` of its drive, the other's momentum turns within `along` of the
  throw's way and gains along it no more, or at the drive's end, and follows through over
  `throwing.follow`. The other falls as a thrown body
  does; a heavier or braced one is only shoved, or drags the thrower down. `act('crowd', { side,
toward })`: it looks for no other body — what presses it is what its contacts give, as its
  balance reads its capture point carried past where it means it, its own walk none of it —; on
  its feet its forearms held before its chest (`tuning.crowd.guard` of its arm ahead, its elbows
  out), its trunk turned up to `turn` to set a shoulder — `side`, else the nearer — toward where
  the press comes from, wholly once its capture point stands `felt` off, its steps `shuffle` as
  long and `lift` as high, upright while the pushes balance, carried along when they do not; along
  `toward` it presses itself, its weight led `press` ahead; down, its hands guard its head as a
  guard does. Their rows' scenes: other ragdolls of its own asset
  (`needs` `'character'`: `count` of them, the first `ahead` legs before its place and `aside` to
  its right, each next `around` radians on about its place, facing its front or it, standing or —
  `from` `'lying'` — let fall there and at rest, each asked `asked` toward its place once staged,
  the row's object the first one's part `about`), and for `carried` a platform that sets off
  under it lying (`'mover'`); `perform` and `show` take that part as `object`. A body no other's
  hand holds reads no other body, and a crowd of N bodies pressed together casts no more than N
  apart.
- **In a medium** (`ragdollActsMedia.cpp`, law 16 of `ragdollActs.h`). What moves it is the
  medium's own forces on its own parts and what gives under it, through its muscles, its steps and
  the landing law; nothing pushed on it from outside. The ragdoll has no water of its own: the
  world's (`world.physics.water`, `buoyancy.cpp`) alone bears each part up by the water it
  displaces, slows it and, a medium that yields — mud: the water's own `yield` and `suction`, Pa
  (`WaterSpec`), which sink and hold any body, not only a ragdoll —, holds it; the water's pass
  tells the ragdoll each part's share under it at each step, at no cost to a body out of it.
  `act('afloat')`, taking no point and no value, behaves as a body in it: with
  `weightless.floats` of its mass under, it floats as one nothing weighs on — no balance, no
  landing, its limbs the weightless body's posture —; with no engine water there, nothing bears
  it. On its feet in it with `water.wade` set (none as made: it steps as on dry ground), it
  wades: each step lifts its foot `wade` over the surface and lasts as much longer as that way is,
  its arms out as when wary of its footing (`slip.arms`); a planted leg the medium holds past
  `water.pull` of its weight, as its strength leaves it, takes no step — held by both, it stays
  there. `act('swim', { toward })` floats as `afloat` does, with no `afloat` asked: a head-up
  breaststroke along `toward` — with none, straight up:
  it treads water —, its arms pulling for `swim.power` of each `swim.stroke` and its legs kicking
  half a stroke later — trained, from its legs laid along its way behind it as far as its hips swing
  them, no farther either way than `swim.hips`: what lays a swimmer along its way, its kick driving
  the water back —, each stroking joint bearing `swim.strength` of its weight, its way rising
  `swim.climb` over level to bear its head up — trained, its whole stroke kept under the water, let
  down as far as its reach would bring a hand out of it, its wrist its hand's length under the
  surface: a hand in the air pulls on nothing —, its head turned to face along its way to breathe,
  tipped back to the sky as it goes under; the water's drag on its own limbs carries it — a fast
  pull and a slow recovery, relaxed: each arm's joint bearing (power / (1 − power))² of what it
  bears as it pulls, what moves it as far in that longer time, the water's drag and its inertia each
  as the square of its speed. `swim.skill` 0, as made: its strokes as long both ways, it struggles
  and, heavier than the water, sinks; weakened or worn out (`act('fatigue')`), it keeps up the less.
  `act('bounce', { value })` on what gives under its feet — a body that moves: a trampoline's bed
  —, as trained as its landing (`roll.skill`): landed on its feet by the landing law it rides the
  bed on its legs rather than standing on it — standing on one, it leaves its stance for it —, its
  trunk upright (`bounce.tone`), its legs bearing `bounce.strength` of its weight, its feet kept
  under it, its arms spread `bounce.arms`; flown lower than `value` (heights, its centre's rise), it
  drives the bed down at the bottom, its knees bending `bounce.pump` as it comes down and
  straightening as it rises; higher, it gives to it; a landing missed falls as any fall; `value` 0
  or let go of, it lands and stands on the bed. Their rows' scenes: `'water'`, the world's water
  still, its surface `up` heights over its soles, `lift` times as dense as the body; a pool of mud
  (`needs` `'mud'`: a platform `height` heights tall it stands on, its edge `ahead` legs before
  its soles, the pool its drop, the world's water at its level of `density`, `yield` and
  `suction`); a trampoline (`'trampoline'`: a bed
  `height` heights over the ground on a slider whose stop is a spring — `joint.slider`'s `spring`
  —, the body's weight pressing it `give` legs, giving a body on it back `bounce` of its speed),
  the body let go over it by a `'drop'` counted from the ground. One out of water pays nothing for
  swimming, and one bouncing casts two rays a step.
- **In a vehicle** (`ragdollActsRide.cpp`, law 17 of `ragdollActs.h`). What shakes it is what
  moves its seat — the seat, the floor, the frame and the straps, through their contacts and the
  straps' own joints —; no force, impulse or velocity of its own: braked or crashed, it goes on as
  it moved until they stop it. `act('ride', { object, at?, value })` seats it in `object` — a
  vehicle (**Vehicles** above), any body —, its seat the point `at` on it (the object's origin with
  none): its pelvis within `tuning.ride.seat` (0.35 legs) of it, it is `'seated'`; asked away from
  it, it lets itself down into it within `ride.sit`, `'hanging'` till it is in it; asked about
  another object — another vehicle, or the one it waited for come —, it takes its seat anew.
  Riding, it is borne off its feet: no balance, landing nor brace, never `'fallen'` nor `'hanging'`
  while seated; its parts met in its seat as they move in it, not as they move in the
  world — cast in the world, a part leaning on a thin seat back at speed is held in it and pushed
  out behind —; each joint toward the animation's pose on its parent, its hips and knees folded
  `ride.hips` and `ride.knees`, its free hands on its thighs, each bearing its load at its muscle,
  from `ride.relaxed` of the page's (0.4) to `ride.tense` of it (2: braced) by `value`: its trunk
  kept up by its own muscle as long as what moves its seat asks no more of a joint than that muscle
  gives; past it — a jolt —, unaware, its head and limbs loll with it. Its pelvis past `ride.seat`
  of its seat, its seat gone, or not in it within `ride.sit`, it is thrown out for as long as it is
  asked — no longer `'seated'` —: its fall begins anew and its fall's own reflexes take it, its
  hands out, its head guarded, a roll if trained. `act('belt', { object })` straps its pelvis and
  chest to `object` (the world at `at` with none) as a lap and a shoulder belt, buckled where they
  stand as it is first asked: each a distance joint from its anchor a radius behind its part — down
  behind the pelvis, up behind the chest — to the part's front, as long as it lies plus `belt.slack`
  (0.03 legs); it holds the part no farther and never pushes it; past its length it stretches, half
  the body's mass ringing on it at `belt.hertz` (6 Hz), damped `belt.damping` (0.5) of critical, and
  past `belt.strength` (10) of the weight it holds — half the body's — by the
  act's weight it pays out, a load limiter; off its feet — thrown out of its seat — it hangs in its
  straps (`'hanging'`); asked about another object, its straps let go of the old one and buckle
  where it then sits; its straps leave with the body they hold to, and wait
  while the level of detail pauses it. The rows' scene (`needs` `'vehicle'`, start `'riding'`): a
  car of the engine's on a road, an open cabin about its seat sized by the body, its seat's point
  its origin; the body stood on its floor before its seat and let down into it, the car driven at
  full throttle to `speed` legs a second and held there till it strikes a wall that stood `ahead`
  legs before its front. Measured on the test humanoid at 12 legs a second: strapped, its chest
  stays in its seat where unstrapped it is thrown out over the front, braces as it comes down and
  lies beyond the car (`ragdollBehaviourActsMediaVehicle.test.ts`).
- **Tuning** (`RAGDOLL_TUNING`, `ragdollTuning.ts`; its per-character parameters). Every
  length, time, angle and rate of the behaviours, by behaviour then value, each with its default,
  bounds and unit; a length counted in the body's own `measures` — legs, arms, heights —, so one
  table fits a child and a giant. An asset's `tuning` sets some over the defaults, the page's
  `ragdoll.tuning` over both; the page sends the module each length in metres for the body when it
  is made, and again when a value changes (`RAGDOLL_TUNE`). `measures`: a leg from a hip's joint
  down the knee's and the ankle's to the sole, an arm from a shoulder's joint to the hand's tip, the
  height from the lowest capsule to the top of the head, at rest along the model's up; a leg with
  no foot ends at its calf's sole, an arm with no hand at its forearm's tip, and a limb the body
  lacks is a person's share of its height (`RAGDOLL_PROPORTIONS`).
- **Objects on parts.** A part is a joint's end as a body is: `joint.fixed(ragdoll.part('hand', 1),
rifle, { collide: false })` puts an object in a hand, handcuffs are a `distance` or `point`
  joint between two parts' or a part and a rail. `collide: false` lets the two bodies pass through
  each other, and what is so jointed to a part passes
  through every part of that ragdoll: a crate in
  both hands does not strike the forearms. The joint holds while the ragdoll is made
  (`part._engine`), its frame read from where the part stands, and is made again with it after
  `setAsset` or a lost body; until then it waits, as for a body not simulated.
- **A part's own pose** (`parts[i].pose`, the row `jointPose`, `ragdollJointPose.cpp`). Written
  on change (`RAGDOLL_JOINT_POSE`, its part and its three turns), it turns the part's target —
  the animation's — about its joint's own axes and carries every part below it, so its muscles,
  its holds, its balance and its acts all take the posed body for the animation (an arm held
  forward moves its weight, which its stance takes over its feet). Standing, the balance holds it
  on every part it takes from the animation — trunk, head, arms, a leg off the ground —, and a leg
  that carries the body yields it to its plant: its sole stays where it stands, its hip and knee
  reaching it, its knee bending the way the posed leg bends — how far, its plant decides. What
  the pose adds is held within the joint's own limits
  (Jolt's swing-twist clamp: an elbow asked backward stays straight; a joint the clip holds past
  them turns on from there, as smoothly as the pose comes and goes) and reached at
  `tuning.pose.speed`, its target moving no faster. A part the clip moves takes none; that part
  alone, given back, turns to its pose anew. A ragdoll asked none holds and runs none of it.
- **Bodies that are no person.** The roles `tail`, `wing`, `foreLeg` and `hindLeg` are a
  creature's limbs, each a chain of parts of its role from the body out, which the asset compiler
  finds by the tree — a quadruped's four legs, a bird's legs and wings, a tail — and gives its
  kind's joints (stifles and carpi bending back, hocks and elbows forward, a tail of cones, wings
  folding: `docs/compiler/ragdoll.md`). Each reflex and act asks for the parts it drives, found by
  role when the body is made, never from the pose it is made in: a body with nothing to stand on —
  no thigh and calf on a side — is `is('passive')`, never balances nor gets up, and is driven by
  its muscles and holds toward its clip, with its soft limits, its fall's reflexes where its limbs
  have them, a look where it has a head, an aim or a grab where it has arms, and every act on the
  parts it has; the row `otherSkeletons` lets one fall.
- **Joint limits.** A joint's swing cone may be centred off the rest pose: `planeCentre`, then
  `normalCentre` (`R(planeAxis, planeCentre) · R(twistAxis × planeAxis, normalCentre)`), a knee's
  cone in its bend; its twist counted from there. `soft`
  (`margin`, `frequency`, `damping`): a spring within `margin` of a limit slows a limb into it,
  turned back across its cone's edge, the limit hard; a margin wider than half the joint's
  narrowest free range acts as that half, and a cone or twist held locked (a hinge's) has none.
- **Fracture** (`tuning.fracture`, `ragdollFracture.cpp`; none until `strength` is set). The torque a
  joint's limits hold is read each step and evened over `time` (0.05 s: a hard stop takes a blow in
  one step, flesh over a twentieth of a second). Past `strength · π r³ / 4` — the bending of a round
  beam as thick as the thinner of the two parts it joins, `strength` in megapascals — the joint
  breaks: its limits open `give` (1 rad) each way, it and all that hangs below it hang loose, no
  muscle and no hold, whatever the page and the reflexes ask; a leg or the trunk broken under a
  body on its feet, its balance is lost. `ragdoll.is('broken')` and each part's `broken` tell it
  (the state's fourth word, a bit a part, its first 32); `strength` set to 0 makes it whole again,
  and so does making it again (a new asset, the level of detail letting it go). Measured on the
  test humanoid: at 0.25 a fall breaks its legs; at 1 a fall from standing breaks nothing; at 2 a
  body gone limp on its feet breaks its knees as it folds on them, and so does a 2 m fall; at 4,
  neither, nor a 4 m fall. What pulls a joint apart is the tear's (**Torn off** below). With
  `density` set (a person's, some 1000 kg/m³; none at the default) the beam's radius is the
  bone's, not the flesh's: a part's capsule radius, narrowed by √(ρ / `density`) where its capsule
  holds its asset's mass more thinly than that — a heavier build, a coat or armour fitted round the
  same masses holds no thicker bone than those masses make at that density, nor a light hand on a
  wide capsule —, so one `strength`, a material's, breaks the same joints of a thin body and of a
  thick one. The row `fracture` sets it, at 0.25: a blow of 0.45 legs a second on the test
  humanoid's outstretched hand breaks its elbow, driven back past straight, and its wrist, its hand
  flung on into its cone, and it stands on, and so of the humanoid drawn half as thick again, where
  bones as thick as its capsules would break none (`ragdollLimitsInPlace.test.ts`,
  `ragdollFractureThick.test.ts`); across its forearm, its light hand lagging, its wrist alone.
- **Torn off** (`tuning.tear`, `ragdollTear.cpp`; none until `strength` is set). The pull a joint
  holds — what a page's joint breaks by (`breakForce`) — is read each step and evened over
  `fracture.time`; past `strength · π r²` — the section of the thinner of the two parts it joins,
  `r` as the fracture reads a bone's, `strength` in megapascals: a person's flesh, skin and tendons
  stand some 1 to 3, a wrist several kilonewtons — the joint is gone for good, the most strained
  one first, one a step. The part and all that hangs from it are a free body of their own mass and
  inertia, drawn where they go; the ragdoll's laws read them no more: no muscle, no hold, never the
  animation's, no mass in its centre, spin or loads, no hit felt on them, no act on them, and the
  limb they were of gone from its reflexes — an arm lets go of what its hand held and reaches, grips
  and braces with nothing; a leg lost, it has nothing to stand on (`'passive'`) and falls; its head
  lost, it looks at nothing; what it stands on, its trunk's turning moments, its chest's height and
  its fall's reflexes are read anew, and a kneel or any pose on two legs ends with a leg gone.
  `on('torn', fn)` tells each part as it goes (`fn(part)`), and `ragdoll.is('torn')` and each
  part's `torn` tell it (the state's fifth word, a bit a part, its first 32). The part is removed
  for good: given back to the animation or paused by the level of detail and taken again, it
  stays torn, told once; `tear.strength` or `fracture` set to 0 does not put it back — only the
  ragdoll made anew is whole again. The row `breakable` sets a person's 2 MPa:
  a crash's blow on its hand, as a car's bumper meets it, tears the hand off at its wrist and the
  body flung by it goes on a hand less, where the same blow on flesh that never tears
  (`strength` 0) leaves it whole (`ragdollBehaviourActsMediaTear.test.ts`). A shot's wound on a
  part torn off moves to the stump it left; a forearm's stump is drawn in before the chest, where
  the hand left lays its palm on it — held out where the animation holds it, the stump stood past
  that hand's reach (the same file).
- **Collisions while it lives** (`collision`, `part.collision`, `selfCollision`, `struckBy`;
  RAGDOLL_COLLISION). `ragdoll.collision` takes the engine's `CollisionOptions` (profile, object
  type, responses, enabled) at run time, a part's `collision` its own over it (`null`: the
  ragdoll's); set, its parts collide so from the next step, what they now pass through or what lay
  on them woken; set as they stand, nothing is sent.
  `selfCollision` false lets none of its parts meet another (true: each but its parent and those it
  overlaps at rest, as made); `partsApart` reads those pairs, from its asset on its skeleton at rest
  (every pair with `selfCollision` false). A part meeting another of its own body is told to no
  listener: hearing it would ask every contact the world makes whether both sides are one body's.
  `struckBy` lists the channels whose moving bodies' blows its stagger answers (`null`: every
  one; `[]`: none, its parts colliding all the same). `on('struck', fn)` tells each such blow its
  reflexes answer, `fn(part, by)` — the part struck and what struck it —, through the step's event
  words; while none listens the module writes none (RAGDOLL_COLLISION's `struck` flag). Row
  `collisions`: a crate thrown at it passes through a body set to ignore its channel, and is
  stopped once set to stop it.
- **Bullets** (`tuning.bullet`, row `bullets`; none of it at the defaults). Past its push and the
  shot's reactions, a bullet WOUNDS: the struck part and all hanging from it give `give` as a
  hit's stagger gives, whatever the push, for `weak`, then gather over `recover`; it WEARS the
  whole body by `wear` — what every grip, lift, drag and throw has of its strength —; each hit adds
  to what the last left by `adds` (0 the larger, 1 its share of what was left whole: a burst lands
  on a body already yielding and brings it down); struck on a bone — the pelvis, the chest, a
  shoulder, the neck, the head — its muscles' snap is `bone` times as strong and its wound as many
  times less, its push and its turn the bullet's own; and it STARTLES: `act('flinch')` at `flinch`
  of its weight from where the bullet came — its guard up, its trunk bent away, its knees dipped
  (it is `'acting'` meanwhile). A showing's
  stimulus `{ kind: 'shot', role, side, toward, speed }` is a bullet with the shot's own reactions.
  A burst is the page's: one `shot` after another.
- **Bumps** (`tuning.bump`, `struckBy`, row `bump`). A moving body striking a part counts as a hit
  past `stagger.struck` — a static body never —, felt `bump.felt` as strongly: the stagger's own
  law, fed by the contacts the module reports, nothing a step. With `bump.share` (none at the
  default: the whole blow, whoever moved; the row sets 1) it is felt by the share of the blow the
  striking body brings — its own speed into the part over the floor the ragdoll stands on, over
  the speed the two closed at —: all of it for a crate thrown at a body standing, none for a crate
  the body walks into, on a moving deck as on the ground. A contact's event names the part it met
  (`event.part`, the one `hit` and `shot` take).
- **A leg swept** (`tuning.slip.sweep`, row `legSweep`, law 14; none at the default: the leg
  takes the blow). A blow past a touch on a planted leg's shin or foot is, by `sweep`, what the
  ground must hold that sole against over the step beside its share of the body's weight — the
  ground's own friction cone, a blow lifting the sole pressing it the less —: past it, the sole is
  thrown off its plant, its leg's mass moved, and slides on as a slipping sole until friction stops
  it: across the leg it stands on, its support goes from under it and it falls to that side, unless
  a step of the other catches it; the same blow on its trunk only staggers it; a leg that bears
  nothing keeps its sole.
- **Level of detail.** `budget.physics.ragdolls` (8) are simulated at once, the nearest the eye
  within `simulationRange`; the others are `demoted`: `'active'` ones follow the clip kinematically,
  `'limp'` ones sleep where they lie, until they are among the nearest again, running no reflex:
  paused, their fall's reflexes go on where they were, told once.
  An `'active'` one off its clip — stepping to catch itself, falling, down, hanging, carried,
  seated, afloat — keeps its place within `simulationRange` whoever stands nearer: let go of, its
  clip would stand it up again. One kept down at rest — its get-up off, a curl or a knock-out
  held, or with nothing to stand on — keeps none. One standing on its clip is ranked by where its
  animation stands, not by its body's sway.
  An `'animated'` ragdoll whose clip stands still costs nothing; one whose clip plays costs its
  kinematic moves.
- **Guides.** `helper.ragdoll(model | ragdoll, { capsule, joint, selected, hovered })`, a ragdoll
  made on any root: each
  capsule and each joint's swing cone on its parent, at each `update()` (made again after
  `setAsset`). `guides.pick(ray)`: `{ part, kind: 'capsule' | 'cone', distance }`, the nearest
  shown one the ray meets — a capsule exactly, a cone by its drawn surface — or `null`; `world.raycast` skips guides. `guides.select(pick | null)` and
  `hover(pick | null)` light one each (selection blue, the hovered handle's yellow), the
  selection over the hover.
- **Check.** `await ragdoll.check(asset, root?)`: every problem of an asset, `{ part, field,
message }` each (`part` -1 for the asset itself), the check going on past each, bound to `root`'s
  skeleton: no part, a parent not a part before it, a bone name its skeleton binds none by, a
  bone none of its skeleton's or two parts on one, a role or side none of the contract's, a number
  past its bound (`RAGDOLL_SCHEMA`), a cone's middle turning its cone past a half turn, a
  `tuning` value past its bounds or none of the table's (`tuning.<behaviour>.<value>`, part -1), a
  turn or axis not unit, a plane axis not normal to the twist
  axis. `checkRagdollAsset(asset, hasBone?)` (`trillion3d/llm`) is the same check by rank,
  synchronous. `ragdoll.make` and `setAsset` refuse an asset by its first.
- **Fit at run time.** `await ragdoll.refit(root, { source, ragdoll })`: the asset the compile fits
  with the job's `ragdoll` settings, its bones bound to `root`'s skeleton; `await
ragdoll.fitPart(root, bone, { source, asset })`: the part it fits to `bone` (a rank, or the name
  one bone bears) made a part, its `parent` ranked in `asset` (a model's own by
  default, none on another root). The compiler itself runs it in the page on the root's sources
  ([Ragdoll](compiler/ragdoll.md#fit-at-run-time)): the same rules, never a second fit; a root
  built raw from a file answers as the model compiled from it.
- **Simulate in the editor.** A world paused while edited (`world.physics.paused`), run while
  simulating; `world.physics.step()` advances it by hand; `ragdoll.mode = 'animated'` stops the
  simulation, the ragdoll at once on its clip; `setAsset` edits it, paused or running. A model the
  editor draws raw — its skinned meshes built in the page, so an edit shows at once — simulates as
  its compiled model does: `ragdoll.make(root, asset)`, its skins ranked as its file ranks them.
- **Schema.** `RAGDOLL_SCHEMA` (`trillion3d/llm`): every field of a part and joint, every control,
  the damping, a shot's reactions, a grab's and a weapon's options, the tuning by behaviour, the
  staging of a showing (`RAGDOLL_STAGING`) by group and the measures, kind, default, bounds, unit
  and meaning — each value its own sentence.
- **Catalogue.** `await ragdoll.catalogue()` (`RagdollCatalogue`): the behaviours by family
  (`RAGDOLL_BEHAVIOURS`, `ragdollBehaviour`) and the closed lists their rows name, the acts
  (`RAGDOLL_ACTS`, `RAGDOLL_ACT_NAMES`), the asset's closed lists and controls (`RAGDOLL_ROLES`,
  `RAGDOLL_CONTROLS`, `RAGDOLL_REFLEXES`, `RAGDOLL_SHOT`…), the staging (`RAGDOLL_STAGING`,
  `stagingValues`) and the tuning with its scales (`RAGDOLL_TUNING`, `defaultTuning`,
  `scaledTuning`, `tuningScale`…) — 33 values, each the very object the package's synchronous
  export of that name is. A family of its own (`ragdollCatalogue`), fetched by the first call, the
  same object at every call: it runs nothing as it loads and loads no ragdoll's code, so a gallery,
  an editor or a form lists the catalogue without the ragdoll family.

## Soft bodies

`mesh.physics = { type: 'cloth' | 'rope' | 'volume', pins, mass, stretch, bend }`.

- **Shape.** Cloth = its triangles; rope = vertices in order; volume = closed, outward triangles
  held up by inside gas (`pressure`, Pa above air at rest). Same-position vertices are one. `pins` =
  vertex indices held in place.
- **Mass** by area (rope: length): 0.2 kg/m² (`SOFT_AREAL_DENSITY`), 0.065 kg/m
  (`SOFT_LINEAR_DENSITY`).
- **Stiffness.** `stretch`, `bend` = compliances (inverse stiffness); 0 never stretches, `Infinity`
  folds freely. Pinned cloth with `stretch` 0 keeps each free vertex within rest distance of nearest
  pin.
- **Pressure.** Default `SOFT_FOOTPRINT` (a quarter of mean cross-section), or the most its skin
  holds if less. Pressure past what skin holds within a tenth of rest volume throws `RangeError`.
  What the skin holds depends on the fixed step: the module reads it off the body's settings —
  its faces' area, its free vertices' mean mass, its edges' mean compliance (`readSkin`) — and
  reckons it (`skinHolds`, the twin of `soft.ts` `heldPressure`) at the make and again when
  `fixedStep` is written live, so a volume set to a coarser step holds what one made at it holds
  (a pressure it no longer holds is held at the most it does), a compiled model's cooked volume as
  a page's. Module bound (`soft.cpp`, `heldPressure`: `p ≤ v / (step · max(w · A / 3))`, `w`
  vertex inverse mass, `A` face area).
- **Options.** `friction`, `restitution`, `gravityScale`, `damping: { linear }` per vertex; `shape`,
  `sensor`, `ccd`, `decorative`, angular damping throw `RangeError`. No velocity, impulse, joint.
- **Damping.** None declared: `SOFT_DAMPING`, 0.603/s (`−ln(0.99)·60`); falls at most at
  `g / 0.603` (16.3 m/s); declared value wins, 0
  included.
- **Thickness.** Vertices keep 1 cm from contacts.
- **Start.** Free vertices offset up to a millionth of body size (`SOFT_IMPERFECTION`).
- **Bends.** Compliance floor ≥ a fifth of what the four vertices' masses give over a substep
  (`h²·Σ wᵢ|∇ᵢθ|²`), cooked bodies included.
- **Speed.** Vertex speed held under the faster of: fall from a hundred × body size under pull;
  `pull / damping`. Pull = gravity × its scale, never under 9.81 m/s².
- **Place.** Direct scene child. Moved >3 m at once: restarts at rest shape. Worker steps fixed
  1/60 s, ≤4 a frame. At another scale than made: refused
  (`PHYSICS_FAILED`) until back at that scale.
- **Support.** A static body that cloth near a pin starts inside (1 mm deep) is passed through.
- **Divergence.** Non-finite vertices or pose: body leaves simulation (last finite pose stays),
  joints break, `PHYSICS_DIVERGED` (mesh named). Page remakes it (`mesh.physics = ...`).
- **Collisions.** Rigid bodies collide with its vertices; character and soft bodies pass through.
  Events: point = mean of touching vertices.
- **Drawing.** `mesh.physics.vertices`: `x, y, z` per geometry vertex; geometry is dynamic
  ([Geometry rewritten every frame](sdk/canvas-camera-and-teardown/geometry-rewritten-every-frame.md#geometry-rewritten-every-frame)).
  Cooked soft bodies draw via `deformation/soft/softSource.ts`, `soft/cookedSoft.ts`
  ([GPU deformation](engine/gpu-deformation.md#gpu-deformation)).

## Stillness, distance and view

Beyond `world.physics.simulationRange` a body freezes until it returns, its pose sent once where it
stopped. Out of view or hidden it keeps falling, its pose and velocity read every frame as in view (`unseenBodies.test.ts`).
`decorative` bodies meet static world only, simulate only in range and view, leave once asleep (set
`physics` again to resume), joints broken (`j.broken`, `'break'`).

## Budgets

`world.budget.physics` (`world.physics.budget`, the same object), live: a key written that differs
opens the session again, sized by it ([World](#world)); a key that is no budget: `TypeError`
(sealed, or written whole), `PHYSICS_BUDGET` from `createWorld`; a value that is no number:
`TypeError`, one past its bounds (`PHYSICS_BUDGET_RULES`): `RangeError` — each refused at the write,
by member, whole, by name or at `createWorld`, before any session reads it. Defaults
`DEFAULT_PHYSICS_BUDGET`.

| Key                  | Default                     | Bounds                                                                                                         | Takes                                       |
| -------------------- | --------------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| `bodies`             | 16384                       | bodies                                                                                                         | whole, 1 to 16777215 (an engine id's slots) |
| `decorative`         | 1024                        | decorative bodies                                                                                              | whole, from 0                               |
| `ragdolls`           | 8                           | ragdolls simulated at once, nearest the eye; the others let go ([Ragdolls](#ragdolls))                         | whole, from 0                               |
| `memoryBytes`        | 128 MiB                     | module memory; half holds static collision; static mesh past it refused naming `memoryBytes`                   | whole bytes, 32 MiB (the module's) to 4 GiB |
| `bodyPairs`          | 65536                       | body pairs per step                                                                                            | whole, from 1                               |
| `contactConstraints` | 32768                       | contacts per step                                                                                              | whole, from 1                               |
| `contactEvents`      | 4096                        | contact events per step                                                                                        | whole, from 1                               |
| `threads`            | 8                           | module thread pool incl. worker, on cross-origin isolated page (1 elsewhere), ≤ logical cores minus page's own | whole, from 1                               |
| `softVertices`       | 16384 (four 64 × 64 cloths) | all soft bodies' vertices at once                                                                              | whole, from 0                               |

| Case                                                                | Refusal                                                                                                |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| key not a budget                                                    | `PHYSICS_BUDGET` from `createWorld`; `TypeError` when added to `world.budget.physics` or written whole |
| value past its bounds                                               | `RangeError` at the write, nothing opened                                                              |
| request past one, or step finding more pairs/contacts than budgeted | `PHYSICS_BUDGET` on `world.physics.error`                                                              |
| soft body past `softVertices`                                       | `PHYSICS_BUDGET` naming `softVertices`                                                                 |
| `enter` past events budget                                          | `stats.droppedEvents`; its `leave` never sent                                                          |

**Cost.** `stats.mainMs` = page's share; worker step = `stats.stepMs` (mean), `stats.stepMaxMs`.

## Compiled models

A model loaded by `scene.load()` collides with its own triangles (cook: `physics.json`,
[FORMAT.md](FORMAT.md)); tiles stream in around every moving body and the eye — the avatar in hand's
eyes, else the camera — up to simulation range, nearest first, within half of `budget.physics.memoryBytes`. A tile streamed out wakes nothing: a body asleep on it sleeps on where it was, for the tile's return; a mesh taken out of the scene, or its `physics` taken away, wakes what rested on it. Other format or engine-build cook:
`PHYSICS_FORMAT`; no cook: no collision. Tile or soft-body settings
the server refuses: `RESOURCE_HTTP_ERROR` on `world.physics.error`; the page's security policy
refusing them, or refusing to compile the physics module (`'wasm-unsafe-eval'`):
`RESOURCE_BLOCKED_BY_POLICY` there ([Files over HTTP](sdk/create-a-world.md#files-over-http)).

**Decoration.** `scene.load(url, { collision: false })`, or `model.collision = false` at any time:
the model is drawn alone, its cook not read, its ground, declared bodies and cloth let go of until
`collision` is `true` again (`modelCollision.test.ts`). `scene.toJSON()` keeps it. Its ragdoll is
not its cook: it runs by its own `mode` while the world's physics does, whatever `collision` says
(`ragdollCollision.test.ts`).
One node alone:
`model.setNodeCollision(node, false)` — `node` a rank of its file (`skeleton.bones` `index`, a
cell's node too) or the first by rank of a name — lets go of that node's ground, and of the body or
cloth its file declares on it (a dynamic body's subtree's ground with it), from the next frame; the
other nodes and placements keep theirs, `true` makes them again, `model.nodeCollision(node)` reads
it. No recompile: the cook places each node's colliders apart (`physics.json` `instances`), and the
physics reads what collides through the model (`LoadedModel._collides`, cells and nodes set aside
together), nothing per node until one is set aside. `scene.toJSON()` keeps them (`noCollision`).
Unknown name or a rank that is no whole number from 0: `RangeError`; `on` no boolean: `TypeError`
(`nodeCollision.test.ts`, `modelCollision.test.ts`).

**A skinned model collides by its ragdoll.** A node drawing its mesh through a skin is no static ground, and a mesh only such
nodes draw cooks no collider (`physics_cook/skinned.rs`); a floor or a prop of the same file, drawn
as it stands, is ground as any. A cache cooked before held its skin at rest as ground: those
colliders are placed by none, whatever cooked the file — no body, no query, no ragdoll meets them
(`tileSkinned.test.ts`, `ragdollCollision.test.ts`; end to end on the compiled `skinned-figure`,
`ragdollCompiled.test.ts`).

Tiles use source's `KHR_physics_rigid_bodies` collider, else `DEFAULT_MATTER`. Every drawn node is
static ground except one drawing through a skin, and one declaring a `motion`: its body as cooked,
counted in `budget.physics`, with motion's mass, centre of mass, inertia, else cooked ones.
Kinematic: follows its model, pushing what it meets. Dynamic: simulates; its subtree drawn where
simulation puts it. Partitioned model: body made when the cell drawing its node is placed, released
when cell leaves. Shape the module cannot make at body scale: `PHYSICS_FAILED` naming its node,
which stays static ground.

## Exact raycast

`await world.raycast(at, { exact: true })`: compiled model hit on cooked triangles (names model and
triangle's glTF `material`), body on its shape.

- `{ shape: { type: 'sphere', radius } }` (or `box` with `halfExtents`, `capsule` with `halfHeight`,
  `radius`) sweeps that shape.
- `maxDistance` defaults `camera.far`; `ignore` names a body to pass through.
- `collision` (`{ channel, responses }`, default the sight channel, all stopped): stops at what
  stops its channel.
- `channels: [...]`: stops at bodies on those channels, whatever they answer
  (`{ exact: true, channels: ['scenery', 'mover'] }`: level and movable bodies, triggers
  included).
- The `'character'` controls' capsule is named by `world.camera`: a hit on it names the camera,
  `ignore: world.camera` passes through it.
- A ragdoll's body: the hit names its root (`object`) and the part met (`part`, a
  `RagdollPartControl`, absent on any other body), which `ragdoll.hit` and `ragdoll.shot` take; an
  overlap's hits too, one a part met. The `ragdoll` profile ignores the sight channel: ask
  `{ exact: true, channels: ['prop'] }`.

**Between steps.** A physics raycast or overlap reads the bodies where the last step left them and
holds back no step, at any rate: a move written since waits for the frame's step, as the frame
sends it. **Arm camera**: the `'character'` controls and a possessed avatar carry one
(`world.controls.armLength`,
[Camera controllers](sdk/canvas-camera-and-teardown/camera-controllers.md#the-character-seen-from-outside)),
its sweep in `armProbeChannel` through every body under the avatar's node (an ignore set of the
module, `jolt_ignore_set`); a page's own sweeps a sphere back from
the pivot each frame, in the camera channel, through the character, and stops the camera at the
hit:

```js
const hit = await world.raycast(new Ray(pivot, back), {
  shape: { type: 'sphere', radius: 0.2 },
  collision: { channel: 'camera' },
  ignore: world.camera,
  maxDistance: armLength,
})
const length = hit ? hit.distance : armLength
```

Without `exact` or `shape`, `world.raycast` uses the GPU ray query on drawn triangles
([Picking](sdk/canvas-camera-and-teardown/picking-moving-and-saving.md#picking-moving-and-saving)).
Physics off: `PHYSICS_OFF`.

## The character

`world.controls` `'character'`
([Camera controllers](sdk/canvas-camera-and-teardown/camera-controllers.md#camera-controllers)):
its keys, or a game's `input` in their place, and its camera at the eye or on an arm camera. Its
controller is the avatar module's ([Engine modules](engine/modules.md), `avatar`, on by default): with
the module off, `kind = 'character'` is kept but makes no character — no body in the simulation,
no keys heard — and the camera stands where it stood, until the module runs again.

### Movement modes

Four `body.mode`s: `walking` on floor, `falling` in air, `swimming` in `world.physics.water`
(capsule centre under surface, `canSwim`), `flying` while `flying` set. Swimming/flying: wish in
three axes (head pitch, Space rises, C sinks), `fluidFriction` 0.3 (half flying, scaled by depth
swimming); `maxAcceleration` (20.48 m/s²) up to `swimSpeed` (3 m/s) or `flySpeed` (6 m/s);
`swimBraking`, `flyBraking` (0) slow it with no key; `buoyancy` (1) × depth lifts a swimmer.

**Crouch.** `canCrouch` (false): crouch key (C) shrinks capsule to `crouchedHeight` (0.8 m), walks
at `crouchedSpeed` (half walk), stands only where room allows; `crouchKeepsBase` (false) keeps
capsule base in place, else its centre.

**Walking and falling.** On floor velocity turns toward wish by `groundFriction` (8/s), gathers
`maxAcceleration` (20.48 m/s²) up to `walkSpeed` (6 m/s); no key: braked by friction doubled
(`brakingFrictionFactor` 2) and `brakingDecelerationWalking` (20.48 m/s²), in sub-steps of
`brakingSubStepTime` (1/33 s), stopped dead under 0.1 m/s. In air:
`fallingLateralFriction` (0), `brakingDecelerationFalling` (0); keys push with `airControl` (0.05),
× `airControlBoostMultiplier` (2) while sideways speed < `airControlBoostVelocityThreshold`
(0.25 m/s); fall held to `terminalVelocity` (40 m/s). Jump leaves at `jumpSpeed` (4.2 m/s). Tick cut
into sub-steps ≤ `maxSimulationTimeStep` (0.05 s), ≤ `maxSimulationIterations` (8);
`maxJumpApexAttemptsPerSimulation` (2). `minAnalogWalkSpeed` (0).

**Jumps.** Press read at next step's start: jumps if not crouched and fewer than
`jumpMaxCount` (1) jumps since last landing (a walk off an edge counts as used), leaving at ≥
`jumpSpeed`. With `jumpMaxHoldTime` (0) above zero the press stays while key held and keeps
`jumpSpeed` as least upward speed (`dontFallBelowJumpZVelocityDuringJump`, true), gravity pulling
meanwhile (`applyGravityWhileJumping`, true). Landing returns the jumps.

```ts
world.controls = 'character'
world.controls.groundFriction = 4 // a slippery floor: turns and brakes more gently
world.controls.airControl = 0.5 // steer a jump
world.controls.jumpMaxCount = 2 // a double jump
world.controls.canCrouch = true // C crouches
world.controls.flying = true // C sinks, Space rises, the head steers
```
