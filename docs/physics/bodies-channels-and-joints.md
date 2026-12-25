# Bodies, collision channels, overlap queries and joints

Part of [Physics](../PHYSICS.md).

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
  ([terrain](../sdk/terrain.md#collision)). Unbuildable shape, or stretched/mirrored compound:
  `PHYSICS_FAILED` (mesh named).
- **Place.** Dynamic body = direct scene child (`PHYSICS_NESTED`); given to a group, it leaves the simulation. `position.set` teleports dynamic,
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
[Ragdolls](ragdolls-make-and-members.md#ragdolls)); `world.physics.add(j)` / `remove(j)`.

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
