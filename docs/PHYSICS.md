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

## World

`createWorld(canvas, { physics: { gravity, budget, simulationRange, step, restitutionThreshold } })`;
each is also a live `world.physics` property, `step` as `fixedStep`.

| `world.physics.`       | Type                                                                                                                                                               | Default                      | Refusal                                             |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------- | --------------------------------------------------- |
| `enabled`              | boolean                                                                                                                                                            | `createWorld`'s `physics`    | —                                                   |
| `gravity`              | live vector, or `'earth'`, `'moon'`, `'mars'`, `'none'`                                                                                                            | `'earth'`                    | —                                                   |
| `paused`               | boolean                                                                                                                                                            | `false`                      | —                                                   |
| `step(steps)`          | stands it still, then the next frames take `steps` fixed steps (1 by default), a frame's catch-up at most each: Unreal's frame advance; a world at rest takes none | —                            | not a whole number from 1: `RangeError`             |
| `timeScale`            | number: 0.25 slow motion, 0 still                                                                                                                                  | 1                            | negative/infinite: `RangeError`                     |
| `simulationRange`      | metres around camera where bodies simulate                                                                                                                         | `null`: follows `camera.far` | not `null` or finite > 0: `RangeError`              |
| `fixedStep`            | seconds of one fixed step (the option `step`); the next step takes it, in place (below)                                                                            | 1/60                         | not finite > 0: `RangeError`                        |
| `restitutionThreshold` | m/s²: a landing slower than it × the step does not bounce; the next step reads it (`jolt_restitution`, Jolt's `mMinVelocityForRestitution`), no body made again    | 10                           | negative/infinite: `RangeError`                     |
| `budget`               | the envelopes, live (`world.budget.physics`, [Budgets](#budgets)); written whole, the keys given over the current ones, one session opened                         | `DEFAULT_PHYSICS_BUDGET`     | not an object: `TypeError`; key, value: see Budgets |
| `water`                | `{ level, waves, density, linearDrag, angularDrag, current }` or `null`                                                                                            | `null`                       | wave out of range: `RangeError`                     |
| `stats`, `error`       | read only                                                                                                                                                          | —                            | —                                                   |

**Options a session starts with, live.** As Unreal's solver takes a new step and restitution
threshold live (`FPhysicsSolverBase::SetAsyncDeltaTime`, `SetRestitutionThreshold`), never making
its scene again, a running world takes `fixedStep` and `restitutionThreshold` at the next step, in
order, the session kept (`jolt_fixed_step`, `jolt_restitution`): what was made with the step — the
restitution speed, the soft bodies' bend floors and held pressure, the vehicles' anti-roll bars —
is set again for it in place, every body, wheel, engine and gear moving on as it moved; the page's
clock owes its next steps in it and the water's waves run on unbroken (`liveOptions.test.ts`,
`restitutionLive.test.ts`, `fixedStepLive.test.ts`). `budget` sizes the module, which no running
simulation can resize: a write that differs ends the session and opens a new one on it at once,
the world carried over from one step of the old simulation. Each body is made again from the page,
those taken out kept out, each soft body made in its page's rest shape; then the state of every
dynamic body — a page's mesh, a model's body that moves its node, a ragdoll's part, a vehicle's
chassis: its place, turn, velocities and sleep —, each soft body's vertices with their velocities,
each vehicle's engine rpm, gear, clutch and shift timers, wheel spin, angle and suspension and the
hand on its wheel, and the character's drive — its velocity in the air, its jump held, its floor —
is read out of the module that ends, after the steps sent to it, and into the new one after the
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

**By name.** `enabled`, `paused`, `timeScale`, `simulationRange`, `fixedStep`,
`restitutionThreshold` and `budget` (whole; read back a copy) are read and written by name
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
sensor, ccd, decorative, friction, restitution, damping, collision, maxAngularVelocity,
centerOfMassOffset, inertiaScale, startAwake }`.

- **Shape** from geometry: box, sphere, capsule, cylinder = primitive (scaled); other mesh =
  triangles if static, convex hull if moving. Dynamic `{ type: 'triangles' }` refused. `{ type:
'compound', parts }`: primitives with `position`, `quaternion`, one positive scale on all axes.
  `{ type: 'cylinder', halfHeight, radius, radiusBottom }` tapers from `radius` to `radiusBottom`,
  as `geometry.cylinder(radiusTop, radiusBottom, height)`. `{ type: 'heightField', sampleCount,
quad, heights, materials?, quadMaterials? }` (Jolt's `HeightFieldShape`, static alone): `sampleCount²`
  heights (3 a side at least, finite, `FLOAT32_MAX` no ground) `quad` metres apart from the
  object's origin, row by row along x; each quad of one of `materials` (`{ friction?, restitution? }`,
  at most 254, a value left out the body's) by its rank in `quadMaterials`, 255
  (`HEIGHT_FIELD_HOLE`) a hole that no contact, ray, wheel nor the character meets (shape casts and
  overlaps still do). The page writes the arrays, then
  `mesh.physics.writeHeightField('heights' | 'materials', { x, z, width, depth })` sends that
  region alone (a height not finite, a rank of no material: `RangeError`), wakes what stands on the
  ground it changed and lifts by what it rose what raised ground would bury, the character too
  (`heightField.test.ts`); the terrain's components are such bodies
  ([terrain](sdk/terrain.md#collision)). Unbuildable shape, or stretched/mirrored compound:
  `PHYSICS_FAILED` (mesh named). A shape `type` none of these, a compound part none of the four
  primitives, or a compound of no parts: `TypeError` naming it at the write (`objectPhysics.test.ts`).
- **Place.** Dynamic body = direct scene child (`PHYSICS_NESTED`). `position.set` teleports dynamic,
  drives kinematic there, pushing what it meets.
- **Group.** `group.physics` is a mesh's, its shape declared: a group has no geometry to take one
  from. Box, sphere, capsule, cylinder, `{ type: 'compound', parts }` or height field: one body, its
  children posed with it, its contacts heard as a mesh's. No shape, `'hull'`, `'triangles'` or a
  soft body: `PHYSICS_FAILED` naming the group, at the write — never in a frame —, a spline mesh or
  a terrain (groups too) told of its own `collision`; a sphere, capsule
  or cylinder its scale stretches, at the frame that would make it. Matter the default unless set
  on the body; a clone holds none (`groupPhysics.test.ts`).
- **Mass, matter.** `mass` in kg, else material density × shape volume. Material `physics: 'wood' |
'metal' | 'rubber' | 'ice' | 'stone' | 'glass'`, own `density`, `friction`, `restitution`; body
  `friction`, `restitution` override. `damping: { linear, angular }` = share
  of speed lost per second (`dv/dt = −c·v`; 0.05 default, 0 keeps all; negative: `RangeError`),
  set at creation. `mesh.physics.ccd = true` set later: motion quality changes at the next step.
- **Instance** (Unreal's `BodyInstance`), set at creation: `maxAngularVelocity` (rad/s, 20π: a
  faster spin is cut each step); `centerOfMassOffset` (`[x, y, z]` m, object's frame before scale:
  the body turns about it, inertia moved there by the parallel-axis theorem); `inertiaScale`
  (`[x, y, z]`, the inertia of the shape stretched so at the same mass: 2 along x turns it 2.5×
  harder about y and z); `startAwake` (`true`; `false`: asleep in the air until touched, pushed or
  `wake()`d, at its first making only, and unless launched: made again for a new scale, mass or
  parent, it is awake).
  Out of range: `RangeError` (`bodyInstance.test.ts`). Forms read these structured
  fields, `damping`, a body's `collision` (its profiles, channels, responses and `enabled` names)
  and `shape` (its kinds), and an object's `customDepthStencilWriteMask` and `shadowCapsules`
  from `STRUCTURED_FIELDS_SCHEMA` (`trillion3d/llm`); its `lightingChannels`, a set of switches,
  with its other fields (`OBJECT_DEFAULTS_SCHEMA.fields`, written by name by `fields()`).
- **Motion.** `mesh.physics.velocity` (read: last step's; write: launch), `angularVelocity`
  (rad/s, world axes; read: last step's; write: spin, zero stops it). A body is made with the
  velocities its physics holds: written before the frame that makes it (a ball launched as it is
  added), or its last step's when made again for a new scale, mass or parent, as Unreal's body
  keeps its velocity (`launchVelocity.test.ts`). `applyImpulse(x, y, z)`,
  `wake()`, `asleep`. A velocity, impulse, force, force point or torque with a component not
  finite: `RangeError` naming it, before the simulation sees it (`objectPhysicsHost.test.ts`).
- **Forces.** `applyForce(force, point?)` (N, world frame; through `point` it turns the body too)
  and `applyTorque(torque)` (N·m) act over the simulated time of the frame that sends them, as
  the impulse `force × seconds` before its steps: applied each frame, the same push at any frame
  rate (`bodyPushes.test.ts`); paused, none. Over a frame of no step, sent with the next. A force
  held on a body of a world at rest wakes it and the world, as Unreal's `AddForce` does; a zero one
  through the centre of mass wakes nothing, through a point it does, as there
  (`restingPushes.test.ts`).
- **Events.** `on('contact' | 'enter' | 'leave')` gives other object — as a scene query names it:
  the model for its cooked or ragdoll bodies (`contactsNamed.test.ts`) —, impulse estimate, point;
  merged in body pair key order (`contactThreads.test.ts`). A body that leaves the simulation —
  taken out of the scene, its `physics` replaced, its shape or matter changed, made again at a new
  scale, retired asleep, refused, diverged — hears `leave` of each pair it touched: impulse 0,
  point at the origin, the other side named as its body went. It is told once the work that let
  the body go is done — at the end of that frame, at the next tick before its events, or as the
  session ends —, never inside the scene's walk or the page's own write (a rescale), so a handler
  may change the scene, read at the next frame, or end the session. The other side hears its own
  `leave` at the next tick, as before. Put back and met again, it hears `leave` then `enter` once;
  the session's end tells it nothing more of those pairs (`budgetReopen.test.ts`). Every event of
  a body goes to the `physics` it was made with — the one that heard `enter` —, whatever its mesh
  holds since: `physics` cleared or replaced, even in its own `enter` handler, those handlers hear
  the rest of that tick and its `leave`, and the tick and the frame go on whole
  (`contactsLeft.test.ts`). A handler that throws — here or at a joint's `break`; not a ragdoll's
  (`ragdoll.on`), whose throw goes up through the tick, the frame or the session's end that told
  it — stops nothing of the engine's: what it threw is said on the console and reported as an
  uncaught error is (`reportError`, the page's `error` listeners hear it, as a DOM listener's
  throw), and the body's other handlers, the tick's later events, its rest and results, every
  other joint and the frame go on (`pageThrows.test.ts`). Until the frame lets it go, every other
  reader takes that `physics` too: whether its pose retires it decorative, the water's wake, its
  flags sent, a session opened
  again on new envelopes (which carries none of its world: the new one starts afresh), a soft
  body's `vertices` (`slotPhysics.test.ts`, `softPage.test.ts`).

## Collision channels and responses

Body = one of 64 channels; answers each channel `ignore`, `overlap` or `block`. Two bodies meet by
the lesser of the two answers: both block = collide; lesser overlap = pass through and report
(`enter` / `leave`); either ignores = no meeting. Channels 0–63, name or number:
eight engine's (`worldStatic`, `worldDynamic`, `pawn`, `visibility`, `camera`, `physicsBody`,
`vehicle`, `destructible`), six reserved (`engineTrace1`..`6`), fifty game's (`gameTrace1`..`50`).

`collision: { profile, objectType, responses, enabled }`. **Profile** sets object type and a
response per channel (unnamed = `block`): `NoCollision`, `BlockAll`, `OverlapAll`, `BlockAllDynamic`,
`OverlapAllDynamic`, `IgnoreOnlyPawn`, `OverlapOnlyPawn`, `Pawn`, `Spectator`, `CharacterMesh`,
`PhysicsActor`, `Destructible`, `InvisibleWall`, `InvisibleWallDynamic`, `Trigger`, `Ragdoll`,
`Vehicle`, `UI`. `responses` overrides channels, `objectType` the channel, `enabled` (`'noCollision'
| 'queryOnly' | 'physicsOnly' | 'queryAndPhysics'`); unsimulated = sensor. Left out: static `BlockAll`, dynamic `PhysicsActor`, kinematic
`BlockAllDynamic`, `sensor` `OverlapAllDynamic`, `decorative` debris `block` to `worldStatic`,
`ignore` to rest. Set at body creation.

```ts
// A trigger that only the pawn sets off, and a crate on a channel of the game's own.
door.physics = {
  type: 'static',
  sensor: true,
  collision: { profile: 'Trigger', responses: { pawn: 'overlap', physicsBody: 'ignore' } },
}
crate.physics = { collision: { objectType: 'gameTrace1', responses: { pawn: 'overlap' } } }
```

## Overlap queries

`await world.physics.overlap(shape, options)`: what a `sphere`, `box` or `capsule` meets at
`options.at` (`rotation`). `channel` (`{ objectType, responses }`, default visibility
channel, all blocked): by the rule above; `objectTypes: [...]`: every body of those channels. `mode`: `'multi'` (all, default), `'any'` (first met), `'blocking'` (first blocking);
`ignore` names a body to pass through. Answer `{ hits: { object, blocking, material }[], blocking }`,
engine-id order; physics off throws `PHYSICS_OFF`.

```ts
const { hits, blocking } = await world.physics.overlap(
  { type: 'box', halfExtents: { x: 1, y: 1, z: 1 } },
  { at: door.position, channel: { objectType: 'pawn' }, mode: 'multi' },
)
const anyCrate =
  (
    await world.physics.overlap(
      { type: 'sphere', radius: 2 },
      { at, objectTypes: ['physicsBody'], mode: 'any' },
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
  `v.drive(input)`. `v.speed` (m/s forward), `v.gear` (−1 reverse, 0 neutral), `v.rpm`.
- **Specs.** Defaults `VEHICLE_SPECS` (`packages/sdk-core/src/physics/vehicle/vehicleSpec.ts`); every
  number an option (`torquePerKg`, torque curve, gears, suspension, turning radius, ...). The
  engine's peak is `torquePerKg` × body mass, or `maxTorque` in N·m whatever the mass (Unreal's
  `MaxTorque`; not both; `maxTorque: 0` is no drive, the very command of `torquePerKg: 0`: the
  car rests on its wheels, its engine idling, its inertia never below Unreal's least, 0.01 kg·m²,
  and stays in neutral: Jolt holds an engine at its idle, which in gear would creep it)
  (`vehicleSizes.test.ts`). The steered wheels' lock is read from `turnRadius` and the wheelbase,
  or is `maxSteerAngle` in radians, in (0, π/2), as ADS and Unreal give it (not both)
  (`vehicleWheels.test.ts`).
- **Gearbox.** Jolt's `VehicleTransmissionSettings`: `gears` (1 to 6 ratios), `reverse` (positive,
  the module negates it), `finalDrive` (the differentials' ratio; Jolt's gearbox has none),
  `shiftUpRPM` / `shiftDownRPM`, `clutch`, and `switchTime` (0.5 s), `clutchReleaseTime` (0.3 s),
  `switchLatency` (0.5 s), Jolt's own defaults. The car's default stays the Corvette's six
  gears (the module's five, plus 0.50); pass `gears` for five. The gearbox is automatic: Jolt's
  manual mode needs a shift input the vehicle does not have. A tracked vehicle takes the shift times too
  (`vehicle.test.ts`, `vehicleCommands.test.ts`; each time timed on the module, `vehicleShifts.test.ts`).
- **Refusals** (`RangeError`): wheel not a body child, wrong wheel count, >6 gears, a gear, `reverse`, `finalDrive` or `clutch` not above 0, `shiftDownRPM` not above 0 or not below `shiftUpRPM`, `shiftUpRPM` not below `maxRPM`, `idleRPM` below 0 or above `maxRPM` (Jolt's own bounds), a shift time below 0, `maxTorque`
  below 0 or beside `torquePerKg`, `maxSteerAngle` out of (0, π/2) or beside `turnRadius`, a size not above 0, a wheel without bounds whose size is read, option its
  kind never reads, named with why (car: `trackTurn`, `maxLean`; motorcycle: `drive`, `trackTurn`, `antiRoll`; tracked:
  `clutch`, `drive`, `turnRadius`, `maxSteerAngle`, `antiRoll`, `maxLean`; published, frozen, as
  `VEHICLE_UNREAD_OPTIONS` beside `VEHICLE_SPECS`, what a form leaves out of a kind), `suspensionTravel` not longer than sag
  `9.81 / (2π suspensionFrequency)²`.

## Ragdolls

`await ragdoll.make(root, asset, { collision? })` makes the ragdoll of a skeleton — Unreal's
Physics Asset with its physical animation, simulated on any skeletal mesh component: one capsule
body a part, one swing-twist joint to its parent part, a part kept off its parent and off the parts
it overlaps at rest. `root` is a compiled model, its bones its file's nodes at rest
(`model.skeleton`), or any node whose subtree holds skinned meshes (`mesh.skeleton`), its bones
their joints, ranked as their skeleton says (`animation.skeleton(bones, inverseBindMatrices,
ranks)`, the file's node ranks — a glTF skin's `joints` —, else their rank in `bones`), at their
bind pose in the root's frame. `await model.ragdoll(asset?, { collision? })` is the same call on a
model, the compile's `model.skeleton.ragdoll` when `asset` is left out. `asset` is a
`RagdollAsset` (`packages/sdk-core/src/physics/ragdoll/ragdollAsset.ts`) — its types JSON's (a role a
string, a side a number, a vector a list), so one read from a file is an asset as it stands, the
check, not the type, refusing a wrong value —, bound to the skeleton as Unreal binds a physics asset: a part naming its bone (`boneName`, which the compile writes) moves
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

| `ragdoll.`                                                              | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Default                            | Refusal                                                                                                                                                       |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mode`                                                                  | `'animated'`: kinematic, follows the clip, pushes what it meets; `'active'`: muscles and hold drive it toward the clip, it reacts to hits; `'limp'`: plain ragdoll. `'animated'` set from another is back on the clip at once, bodies put there still, a paused world's too: the editor's simulation stop                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `'animated'`                       | other: `RangeError`                                                                                                                                           |
| `strength`                                                              | every part's muscle at once (Unreal's strength multiplier)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | 1                                  | outside 0–4: `RangeError`                                                                                                                                     |
| `hold`                                                                  | in `'active'`, how firmly parts are held at the clip's place in the world (1 stands as animated; 0 muscles alone: it keeps its shape, not its balance)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | 1                                  | outside 0–1                                                                                                                                                   |
| `parts[i].strength` / `.blend`                                          | a part's muscle (1 holds its limb out against three times its weight) / how much of its body is drawn (0 the clip exactly; in `'active'` a part of blend 0 is kinematic and holds its children, which alone react)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | 1 / 1                              | outside 0–4 / 0–1                                                                                                                                             |
| `parts[i].position`, `.quaternion`                                      | where the part's body stands now (the clip's place when `'animated'`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | —                                  | read only                                                                                                                                                     |
| `part(i)`, `part(role, side?)`, `below(part)`                           | a part, the parts hanging from it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | —                                  | none: `RangeError`                                                                                                                                            |
| `hit(point, impulse, part?)`                                            | pushes the part nearest `point` — or `part`, named, or its rank — (N·s, world); returns it; an `'animated'` part takes none, nor a demoted ragdoll. Asked before the ragdoll is made, or in the frame its mode changes, it lands once its bodies are simulated — the last 16 asked before it is made                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | —                                  | a number not finite: `RangeError`                                                                                                                             |
| `shot(point, impulse, reactions?, part?)`                               | a bullet: `hit` — on `part` when one is named —, and the body reacts as a shot one: `{ snap, spin, guts, knees, look }` each 0–1 — a flinch (the struck joint twitches some ten degrees, peaking 0.05 s in: `tuning.shot.snapAngle`, `snapTime`), a turn about its height for a hit off its axis, its balance off as well (its legs' through a foot on the ground, its stance turned back to the clip's heading after at `tuning.shot.turnBack`; in the air the bullet's own push alone), doubling over a belly hit, down on its knees before it goes limp and falls on (`'kneeled'`: shins folded back under it, hips over its knees, held by its hips and knees against the ground so a hard shove topples it, trunk sagging, `tuning.shot.kneel…`; an `'active'` one's, whatever its balance reflex), its head to the wound then to where the shot came from (below 1, that share of the way there from where the page's look holds it, else from the clip's) —, `arms`, a reaction time after the bullet, in and out over a moment: `'wound'` (a hand on the wound, none for one on the back of its trunk), `'brace'` (both held out toward where it falls), `'windmill'`, `'aim'` (kept on their aim), `'none'`; a hand that holds a weapon, grips, reaches for a grab or is held by a joint the page made keeps to it, and falling they give way to the brace. Taken in the very frame of the `fall()` that lets it go; an `'animated'` or demoted one takes none; returns the part                      | 1, 0.5, 1, 0, 1, `'wound'`         | outside 0–1, a name or arms none, a number not finite                                                                                                         |
| `lookAt(point \| null)`                                                 | `'active'`: the head turned toward a point of the world as a neck turns it — aside at most `tuning.look.most`, up or down `tuning.look.pitch` of that, a point within `tuning.look.behind` of straight behind keeping the side it turned to —, within its neck's limits, until `null`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | —                                  | not finite                                                                                                                                                    |
| `weapon(side, weapon \| null)`                                          | what the hand on `side` (-1, 1) aims with: `{ object, muzzle?, direction?, support? }` in the object's frame — a simulated object the page joined to the hand; `support`, where the other hand holds it. Until its body is simulated it waits; given what the hand holds already, nothing changes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | bare hand                          | a side not ±1, a direction of no length                                                                                                                       |
| `aim(point \| null, side?)`                                             | `'active'`: the arm on `side` (0 both) points its weapon's line of fire — a bare hand, its hand — at the point, each arm at its own (`aim(p, -1)` then `aim(q, 1)`), the other hand on the support, until `null`, sweeping there at `tuning.aim.speed`, up to it and slowing over `tuning.aim.rise`; a point nearer than the hand draws it in, the arm never turns behind the back, a side with no arm takes none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | —                                  | a side none, not finite                                                                                                                                       |
| `grab(point, { object?, hands?, strength?, pull? })` / `release(side?)` | `'active'` or `'limp'`: the hands reach for the point and grip it once one touches, each hand its own grip, held by a joint until `release`, or a pull past `strength` N (a hand holding fast counts its twist too, as the pull it makes at the fingers) — asked again then, the hand reaches anew —; on `object` the point is in its frame and carried by it — named each frame where the object carries it, nothing changes, and a gripping hand asked anew within `tuning.grab.near` of its grip keeps it —; left out, on the static body it stands in, if any; a free body no heavier than the ragdoll, held by no joint of the page's, is gripped fast and carried, weighed in its balance, anything else by a point the hand turns about; a reaching hand lays its end on the surface its way from the shoulder to the point meets of what it grabs, slowing onto it, never pressing into it, and grips where its end touches — anywhere on `object`; on the static scenery within its hand's length, its end's radius and `tuning.grab.near` of the point —, the end of its arm then passing into what it grips, closed around it; `pull` 0 keeps each arm as it gripped (it hangs at arm's length), 1 a pull-up; two hands on one point take it `tuning.grab.apart` apart — a hand asked beside its other hand's grip, alone or with it, `tuning.grab.apart` from that grip —; hanging, its free arm neither braces nor circles; moved at once to another place it lets go and reaches again / lets go | `hands` 0, 0, 0                    | outside its bound, a side none                                                                                                                                |
| `gripping`                                                              | a hand grips (`'grabbed'`), until the last lets go (`'released'`); made again, a grip it had is told on while its new bodies reach for it, let go once they reach for none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | —                                  | read only                                                                                                                                                     |
| `damping`                                                               | `{ linear, angular, tumble, tumbleAbove }`, live: each part's body's (Unreal's), and the whole body's spin past `tumbleAbove` rad/s (a somersault, a cartwheel)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | 0.05, 0.05, 0, 0                   | outside 0–100, a name none                                                                                                                                    |
| `tuning`                                                                | what fits its behaviours to its body, by behaviour then value (`RAGDOLL_TUNING`); set, the values given replace theirs, kept over `setAsset`; read only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | the table's, the asset's over them | past a value's bounds, a name none                                                                                                                            |
| `resetTuning()`                                                         | its tuning as its asset gives it: every value set on it since forgotten                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | —                                  | —                                                                                                                                                             |
| `measures`                                                              | `{ height, leg, arm }` at rest, metres: what the tuning's lengths are counted in                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | —                                  | read only                                                                                                                                                     |
| `fall()` / `recover(seconds)`                                           | `'limp'` (its fall's reflexes on unless set to 0; it stays down) / back to `'animated'`, the drawn pose blended into the clip's, eased, exactly the clip's at the end; where the model stands (move it to `parts[0].position` to get up where it lies)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | — / 0.5 s                          | `seconds` outside 0–60                                                                                                                                        |
| `reflexes`                                                              | `{ balance, brace, protectHead, writhe, getUp, stagger, teeter, overWall, windmill }`, live; set whole, the fields given replace theirs                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 1, 1, 1, 0.5, 1, 1, 1, 1, 1        | outside 0–1, a name none: `RangeError`                                                                                                                        |
| `getUpClips`                                                            | `{ faceUp?, faceDown? }`: the clips `getUp` plays, from their first frame, lying as the body does; none: up in place                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `null`                             | —                                                                                                                                                             |
| `fallen`, `settled`                                                     | root dropped below half its standing height under its target — not while its balance holds it on its feet, however far under its model it landed —, or come to lie after a fall — on the ground, or still across a wall or a rail however high — (until back within a quarter and no longer lying, or `'animated'`); every part at rest (asleep, or rested after its fall)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | —                                  | —                                                                                                                                                             |
| `on(event, fn)`                                                         | `'stumbled'` (a step to catch its balance, once a stagger), `'lostBalance'`, `'braced'` (a hand down in the fall), `'fallen'`, `'settled'`, `'gotUp'`, `'teetering'` (held at a drop's edge), `'overWall'`, `'grabbed'`, `'released'`, `'kneeled'` (on its knees after a shot); made again, it tells nothing it told already                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | —                                  | other: `RangeError`                                                                                                                                           |
| `demoted`                                                               | let go by the level of detail                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | —                                  | —                                                                                                                                                             |
| `perform(id, params?)` / `show(id, params?, stimulus?)`                 | a behaviour of the catalogue (`RAGDOLL_BEHAVIOURS`, 96 rows by family: its trigger, params, tuning, the events it tells, the state it ends in): started by its trigger — a reflex's weight, a shot with one reaction, a call, a setting, an act, a group of the tuning —, each param at the row's default unless given, a push counted in the body's legs a second and a point by the body, so a row does the same on any body — its hit or shot strikes the part of its role on its capsule's side the push comes from, and its joints' limits scale from the asset last given, however often, set in place on its live joints (its bodies, their motion, its grips and the hits asked kept; a body at rest stays at rest, the limits holding once it wakes, as Unreal's; asked again as they stand, nothing is sent) / shown whole: the reflexes its row sets, its trigger, then what its row does to the body (a shove, a hit) — or `stimulus`, given in its place (`{ kind: 'none' }`, a shove another way or harder) — a gallery's or an editor's preview                                                                                                                                                                                                                                                                                                                                                                                                                                                 | the row's                          | an id or a param none, a param past its bounds, a part or a role the body lacks, `'attach'` (a joint the page adds): `RangeError`, the ragdoll left as it was |
| `act(name, options?)` / `acting(name)`                                  | what it is asked to do beyond its reflexes (`RAGDOLL_ACTS`, 32 acts, each with its summary, what it takes and its own number's unit and bounds): leans (`'lean'`, `'hipsLean'`, `'forceLean'`), postures (`'crouch'`, `'curl'`, `'pedal'`, `'circleArms'`), conditions (`'shiver'`, `'spasm'`, `'flail'`, `'sway'`, `'health'`, `'fatigue'`, `'injuredArm'`, `'injuredLeg'`, `'giveWay'`, `'avoid'`, `'friction'`, `'weightless'`, `'afloat'` in water), its arms held (`'guard'` up, `'clutch'` at a part of its own), reactions over by themselves (`'flinch'`, `'dodge'`, `'recoil'`, `'blast'`, `'yank'`, `'strike'` — a punch, a shove) and forces held (`'force'`, `'drag'`, `'lift'` — at no speed, a part pinned where it is —, `'stream'`); several run at once, each by its `weight`; `options` are what the act takes — `toward` a way, `at` a point, `object` what it is about (its point then in the object's frame, carried by it), `random` a way of its own, `part` — with `twin`, the same part of the other side too: both wrists, both ankles — and `side`, `value` its own number, a length or a speed in the body's legs —; a held act asked again as it stands writes nothing, `null` lets go of it, one over by itself starts anew each time; an `'active'` ragdoll's, a `'limp'` one taking what asks no balance of it; what pushes or draws it for as long as it is held (`'forceLean'`, `'force'`, `'stream'`, `'drag'`) its steps follow, however many / whether the act is held    | the act's (`RAGDOLL_ACTS[name]`)   | an act none, an option the act takes not, a number past its bounds, a way of no length, a part the body lacks: `RangeError`, the ragdoll left as it was       |
| `is(state)`                                                             | whether it is in a state of `RAGDOLL_STATES` as the simulation last told: `'standing'` (neither limp, fallen, its balance lost, nor on its knees), `'stumbling'`, `'teetering'`, `'lostBalance'`, `'braced'`, `'kneeling'`, `'overWall'`, `'fallen'`, `'faceDown'`, `'settled'`, `'gripping'`, `'acting'` (an act that moves it at work), `'floating'` (nothing weighing on it), `'hanging'` (lifted off its feet by a part), `'pulled'` (a rope of a `yank`, a `drag` or a `lift` holds a part of it), `'broken'` (a joint of it broken, `tuning.fracture`; `part.broken` says which), `'animated'` (the animation's alone: its mode `'animated'`, no `recover` still blending)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | —                                  | a state none: `RangeError`                                                                                                                                    |
| `setAsset(asset)`                                                       | the editor's live edit, one call an undoable edit: the whole asset swapped, bodies and joints made again where it stands; a part on a bone a part moved is that part still, its frame, strength and blend kept, one on another bone hangs from the part above it as the clip holds it; one at rest lies on at rest, nothing told again — one the level of detail let go of in its fall falls on —; an `'active'` one whose model was moved more than a metre since (`RAGDOLL_TELEPORT`) is made on the clip there, as a teleport puts it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | —                                  | as `ragdoll.make`, the ragdoll left as it was                                                                                                                 |
| `dispose()`                                                             | out of the physics, bones back to the clip                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | —                                  | —                                                                                                                                                             |

- **Pose.** Bones are posed through their own nodes — a model's (`model.bone`), or the joints of a
  root's skinned meshes —, as a clip poses them, and told to the world once per frame: GPU skinning
  reads them as an animation, every skinned mesh they bend following. A part's bone is
  drawn between the clip's pose and its body by its `blend`, in its parent's frame; bones between
  parts follow as the clip poses them. The clip's pose is read from the nodes each frame, never the
  ragdoll's own write. Placements of one manifest share their graph, hence their bones.
- **Drive** (`ragdollDrive.cpp`). Kinematic parts are moved onto the clip's frames over the frame's
  steps. Simulated parts: each joint's motors turn the part toward the clip's turn in its parent's
  frame (a 4 Hz spring at strength 1, its torque at most three times its subtree's weight held out);
  the hold springs each part toward the clip's frame in the world (3 Hz, critically damped, its
  motion followed, its weight carried by its share). Masses are evened along each chain for stable
  joints (Jolt's `Stabilize`). The module's per-step controller (`RagdollController`, `ragdoll.h`)
  reads the parts and writes motor targets and strengths: the reflexes are controllers of their own.
- **Reflexes** (`ragdollReflexes.h`, each control law written there; behaviours Unreal
  lacks). The module's controller of the rig runs them each step, before the bodies move,
  deterministic and allocating nothing; all at 0, the pose follower runs alone, bit for bit and at
  the cost it had. _Balance_ (an `'active'` ragdoll on simulated legs): the linear inverted pendulum
  over the planted feet — the centre of pressure at the capture point plus its error to the
  animation's centre, held in the feet's polygon, the ground's force carried past it while the
  angular momentum the trunk's bend and the arms' circling take lasts (a flywheel, as Pratt's) —,
  the pose held about the
  centre of mass, the legs on their ankles by two-bone IK; a _step_ lands an ankle at the capture
  point, on the ground found there (down a kerb, up one), from a foot on the ground — the leg in
  the air of a body on one foot —, a reaction time (`tuning.body.reaction`) after its feet no
  longer hold it, the next steps of a row at once; past a step's reach, four steps, no foot down (a step on its
  way or not: no step in the air, no push from a ground it is off) for longer than a fall of
  `tuning.fall.land` lasts — from less it lands on its feet, its legs giving, and stands on the
  ground it landed on, however far under its model: a step down, a kerb, a low wall jumped off;
  thrown up faster than such a fall lands, it waits for no landing, and in the
  air its holds keep its shape and push its centre nowhere —, a trunk tilted 60° or a pelvis
  dropped a third of a leg, the holds let go: `'lostBalance'`, a fall. Fallen with its balance off
  or on legs the animation moves, its fall begins all the same, and its reflexes after. _Brace_: the chest's ballistic path is
  cast through the scene; the hands reach the impact beside the shoulders, elbows giving as it
  comes; once one touches, each is pressed onto the ground where it stands, never reaching on for an
  impact re-predicted ahead of the chest, its shoulders giving with its elbows: down when the chest
  lands; `'braced'` while a hand is down on a surface, until it lies, and a body hanging by a grip
  braces with no arm. _Protect head_: the head's impact first, or a reaction time after a hit on
  it (a body striking it too): hands beside the head — once braced, a hit on the head alone lifts
  them off the ground —, chin down; standing, the arms rise there and go back, never thrown. _Writhe_: lying — its fall
  landed on the ground, or still across a wall or a rail however high, its centre slower than
  `tuning.fall.landStill` and gathering no speed —, a fading swing about the pose it fell in
  (`tuning.writhe.angle`, the slowest joint every `tuning.writhe.period`, at `tuning.writhe.tone` of
  its muscle, over `tuning.writhe.time`), its muscles fading with it, then relaxed, a limb let down
  where its weight takes it, its swing damped; at rest it is `settled`, face up or down, until it is
  stirred for good — moved fast, or for as long as it took to rest: a tap leaves it at rest. _Get up_ (the page's, `ragdollGetUp.ts`): an `'active'` ragdoll at rest is turned and moved
  so that `getUpClips`' clip of its side, else its animation, lies where its body does — down on
  the ground it lies on: fallen off a ledge, it rises where it landed —, blended in
  as `recover` does — a bone the clip turns and the model's animation does not blends back to the
  animation's value, never to the pose the ragdoll drew it lying in, as Unreal's anim graph tops up
  from the reference pose —; then `'active'` again, `'gotUp'`. _Stagger_: a hit makes the struck
  part and those below it yield, the balance stepping to catch the push; a moving body or vehicle
  striking a part is one once its blow would move what it struck at `tuning.stagger.struck` of a
  full yield's `tuning.stagger.speed` — a quarter: 0.5 m/s on an adult — (as Unreal's physical
  animation answers any impact; the static scene a
  fall lands on strikes nothing). A
  `'limp'` ragdoll runs the fall's alone (brace, protect head, writhe, windmill, over wall).
  _Teeter_: at a drop deeper than `tuning.teeter.drop`, no step lands past the edge; its weight
  past its feet, it is held back leaning away, arms out, until it steadies, its weight comes back
  behind the edge, or it goes over; a step along the edge is still taken.
  _Over wall_: its balance lost against a wall between its knees and its chest, it goes over, trunk
  bent across the top, legs lifted after, carried no faster than it came. _Windmill_: a fall with
  more than 1.15 times a standing fall's time before the chest lands (√(2h/g), h the chest's
  height: some 0.6 s for an adult), or held at an edge, the arms circle the way it turns — at an
  edge, the way it would tip over it
  —, from where they are, coming up to speed and through rest to turn back, taking its spin. What
  a body holds — an object jointed to a part, a weapon — is never its ground, its edge or its wall. The balance's feet stand on ground alone: a sole's end
  with nothing under it carries no weight, so a body pushed past a ledge loses its balance there;
  its hips bend its trunk no faster than `tuning.balance.hipSpeed`, `tuning.balance.hipSide` as
  far to its side and `tuning.balance.hipBack` as far back as forward, its legs reach their ankles
  within `tuning.balance.legReach` of their length; in a world with no gravity
  there is no balance to keep and the pose alone is held.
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
  each other (Unreal's constraint's disabled collision), and what is so jointed to a part passes
  through every part of that ragdoll (Unreal's attached object ignores the skeleton): a crate in
  both hands does not strike the forearms. The joint holds while the ragdoll is made
  (`part._engine`), its frame read from where the part stands, and is made again with it after
  `setAsset` or a lost body; until then it waits, as for a body not simulated.
- **Joint limits.** A joint's swing cone may be centred off the rest pose: `planeCentre`, then
  `normalCentre` (`R(planeAxis, planeCentre) · R(twistAxis × planeAxis, normalCentre)`), a knee's
  cone in its bend, as Unreal's `AngularRotationOffset`; its twist counted from there. `soft`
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
  test humanoid: at 0.25 a blow of 0.45 legs a second on a hand breaks its elbow and it stands on,
  a fall breaks its legs; at 1 a fall from standing breaks nothing; at 2 a body gone limp on its
  feet breaks its knees as it folds on them, and so does a 2 m fall; at 4, neither, nor a 4 m
  fall. What pulls a joint apart is not read: a limb is not torn off.
- **Level of detail.** `budget.physics.ragdolls` (8) are simulated at once, the nearest the eye
  within `simulationRange`; the others are `demoted`: `'active'` ones follow the clip kinematically,
  `'limp'` ones sleep where they lie, until they are among the nearest again, running no reflex:
  paused, their fall's reflexes go on where they were, told once.
  An `'animated'` ragdoll whose clip stands still costs nothing; one whose clip plays costs its
  kinematic moves.
- **Guides.** `helper.ragdoll(model | ragdoll, { capsule, joint, selected, hovered })`, a ragdoll
  made on any root: each
  capsule and each joint's swing cone on its parent, at each `update()` (made again after
  `setAsset`). `guides.pick(ray)`: `{ part, kind: 'capsule' | 'cone', distance }`, the nearest
  shown one the ray meets — a capsule exactly, a cone by its drawn surface — or `null`, as Unreal
  picks a body or a constraint; `world.raycast` skips guides. `guides.select(pick | null)` and
  `hover(pick | null)` light one each (Unreal's selection blue, the hovered handle's yellow), the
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
  one bone bears) made a part (Unreal's Add Body), its `parent` ranked in `asset` (a model's own by
  default, none on another root). The compiler itself runs it in the page on the root's sources
  ([Ragdoll](compiler/ragdoll.md#fit-at-run-time)): the same rules, never a second fit; a root
  built raw from a file answers as the model compiled from it.
- **Simulate in the editor.** A world paused while edited (`world.physics.paused`), run while
  simulating; `world.physics.step()` advances it by hand; `ragdoll.mode = 'animated'` stops the
  simulation, the ragdoll at once on its clip; `setAsset` edits it, paused or running. A model the
  editor draws raw — its skinned meshes built in the page, so an edit shows at once — simulates as
  its compiled model does: `ragdoll.make(root, asset)`, its skins ranked as its file ranks them.
- **Schema.** `RAGDOLL_SCHEMA` (`trillion3d/llm`): every field of a part and joint, every control,
  the damping, a shot's reactions, a grab's and a weapon's options, the tuning by behaviour and the
  measures, kind, default, bounds and meaning.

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
- **Drawing.** `mesh.physics.vertices` (of the `physics` it was made with, whatever the mesh holds
  since): `x, y, z` per geometry vertex; geometry is dynamic
  ([Geometry rewritten every frame](sdk/canvas-camera-and-teardown/geometry-rewritten-every-frame.md#geometry-rewritten-every-frame)).
  Cooked soft bodies draw via `deformation/softSource.ts`, `soft/cookedSoft.ts`
  ([GPU deformation](engine/gpu-deformation.md#gpu-deformation)).

## Stillness, distance and view

Beyond `world.physics.simulationRange` a body freezes until it returns, its pose sent once where it
stopped. Out of view or hidden it keeps falling, its pose and velocity read every frame as in view,
as Unreal moves every simulated body's component (`unseenBodies.test.ts`).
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
[FORMAT.md](FORMAT.md)); tiles stream in around every dynamic body (a kinematic one, which goes
where the page drives it, wants none: `moversOf`) — as far as the shape it collides
with reaches from its origin, a group's declared one too, plus a second of its travel
(`bodyReach.test.ts`) — and the eye — the pawn in hand's
(Unreal's view target's eyes), else the camera — up to simulation range, nearest first, within half of `budget.physics.memoryBytes`. A tile streamed out wakes nothing: a body asleep on it sleeps on where it was, for the tile's return; a mesh or a group taken out of the scene, or its `physics` taken away, wakes what rested on it. Other format or engine-build cook:
`PHYSICS_FORMAT`; no cook: no collision. Tile or soft-body settings
the server refuses: `RESOURCE_HTTP_ERROR` on `world.physics.error`
([Files over HTTP](sdk/create-a-world.md#files-over-http)).

**Decoration.** `scene.load(url, { collision: false })`, or `model.collision = false` at any time:
the model is drawn alone, its cook not read, its ground, declared bodies and cloth let go of until
`collision` is `true` again (`modelCollision.test.ts`). `scene.toJSON()` keeps it. Its ragdoll is
not its cook: it runs by its own `mode` while the world's physics does, whatever `collision` says,
as Unreal's physics asset simulates apart from a component's collision preset
(`ragdollCollision.test.ts`).
One node alone, as Unreal's per-component `SetCollisionEnabled(NoCollision)`:
`model.setNodeCollision(node, false)` — `node` a rank of its file (`skeleton.bones` `index`, a
cell's node too) or the first by rank of a name — lets go of that node's ground, and of the body or
cloth its file declares on it (a dynamic body's subtree's ground with it), from the next frame; the
other nodes and placements keep theirs, `true` makes them again, `model.nodeCollision(node)` reads
it. No recompile: the cook places each node's colliders apart (`physics.json` `instances`), and the
physics reads what collides through the model (`LoadedModel._collides`, cells and nodes set aside
together), nothing per node until one is set aside. `scene.toJSON()` keeps them (`noCollision`).
Unknown name or a rank that is no whole number from 0: `RangeError`; `on` no boolean: `TypeError`
(`nodeCollision.test.ts`, `modelCollision.test.ts`).

**A skinned model collides by its ragdoll.** As an Unreal skeletal mesh, whose collision is its
physics asset alone: a node drawing its mesh through a skin is no static ground, and a mesh only such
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
- `channel` (`{ objectType, responses }`, default visibility channel, all blocked): stops at blockers.
- `objectTypes: [...]`: stops at bodies of those types, whatever they answer
  (`{ exact: true, objectTypes: ['worldStatic', 'worldDynamic'] }`: level and movable bodies,
  triggers included).
- The `'character'` controls' capsule is named by `world.camera`: a hit on it names the camera,
  `ignore: world.camera` passes through it.
- A ragdoll's body: the hit names its root (`object`) and the part met (`part`, a
  `RagdollPartControl`, absent on any other body), which `ragdoll.hit` and `ragdoll.shot` take; an
  overlap's hits too, one a part met. The `Ragdoll` profile ignores the visibility channel: ask
  `{ exact: true, objectTypes: ['physicsBody'] }`.

**Between steps.** A physics raycast or overlap reads the bodies where the last step left them and
holds back no step, at any rate: a move written since waits for the frame's step, as the frame
sends it. **Spring arm**: the `'character'` controls and a possessed pawn carry one
(`world.controls.armLength`,
[Camera controllers](sdk/canvas-camera-and-teardown/camera-controllers.md#the-character-seen-from-outside)),
its sweep in `armProbeChannel` through every body under the pawn's node (an ignore set of the
module, `jolt_ignore_set`, as Unreal ignores the arm's owner); a page's own sweeps a sphere back from
the pivot each frame, in the camera channel, through the character, and stops the camera at the
hit:

```js
const hit = await world.raycast(new Ray(pivot, back), {
  shape: { type: 'sphere', radius: 0.2 },
  channel: { objectType: 'camera' },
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
its keys, or a game's `input` in their place, and its camera at the eye or on a spring arm.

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
