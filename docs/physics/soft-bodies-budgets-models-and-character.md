# Soft bodies, budgets, compiled models, exact raycast and the character

Part of [Physics](../PHYSICS.md).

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
  ([Geometry rewritten every frame](../sdk/canvas-camera-and-teardown/geometry-rewritten-every-frame.md#geometry-rewritten-every-frame)).
  Cooked soft bodies draw via `deformation/soft/softSource.ts`, `soft/cookedSoft.ts`
  ([GPU deformation](../engine/gpu-deformation.md#gpu-deformation)).

## Stillness, distance and view

Beyond `world.physics.simulationRange` a body freezes until it returns, its pose sent once where it
stopped. Out of view or hidden it keeps falling, its pose and velocity read every frame as in view (`unseenBodies.test.ts`).
`decorative` bodies meet static world only, simulate only in range and view, leave once asleep (set
`physics` again to resume), joints broken (`j.broken`, `'break'`).

## Debris on the GPU

`createWorld(canvas, { physics: { gpuDebris: true } })` (`false` by default; no boolean:
`TypeError`) simulates `decorative` bodies on the GPU and draws them from there, with no read of
their poses. Without it the page loads nothing of it (`debrisOff.test.ts`). The physics worker always
carries the code that reads the tiles (`debris/tileTrees.ts`), and does not run it. Each body counts in the
`decorative` budget, moves between two steps as any body, casts its shadow, and leaves once asleep,
at its exact pose (`sessionDebris.test.ts`).

A body goes there as it is made if it is a box, a sphere or a capsule with no sensor, sweep
(`ccd`), channel, contact listener, push held, inertia or offset of its own, and its mesh has no
children and no blended material. It stays in the worker otherwise. A body made before the GPU is
ready, in the world's first frames, stays in the worker too.

All debris stay in the worker, told once as a warning, while the world holds:

- a compiled collider the physics module reads no triangle of;
- compiled colliders in range of more than 1,048,576 triangles, every placement counted;
- water, a `restitutionThreshold` or a `penetrationSlop` of its own, or a scene that is moved;
- a body that moves and stops debris, or a static tapered cylinder.

Debris meet the colliders of compiled models (`debrisTiles.test.ts`). Once the body of a tile is in,
the worker reads the triangles of its shape, once for all its copies. It then builds the tree of each
copy, where the copy stands, and transfers it to the page (`debris/tileTrees.ts`). The page gives the
tree to the GPU and builds none itself. The worker builds between the page's messages, 4096 triangles at
most in a turn: that is the largest tile. So the steps of a frame wait for one turn at most, however many
tiles come at once. While a tile waits, the debris that could reach it are the worker's, so none falls
through it. A tile that its model moves waits until it stands still for a frame.
The GPU holds 80 bytes a triangle, for each placement: 80 MiB at most.

Debris in flight go on in the worker, from the last state read, when one of these comes, when the
device is lost, or when the page moves, pushes, tunes, wakes or joints the body. The same holds when
the page gives the body a child in flight, and when the page moves the scene in flight. That state is
up to 15 steps old. Until then `mesh.position` and `physics.velocity` stay those it was launched with,
and scene queries do not see it.

Limits:

- A contact that a static body listens for is not announced for a debris in flight on the GPU.
- The page may put a debris in flight back at exactly its start pose. The world does not hear it,
  because `mesh.position` has not changed. To launch it again, give the mesh a new `physics`, let a
  frame pass, then write its position.
- A terrain that the page rewrites (`writeHeightField`) makes the page thread rebuild the whole tree
  of that terrain.
- A terrain with a height that is not a number keeps all debris in the worker.

## Budgets

`world.budget.physics` (`world.physics.budget`, the same object), live: a key written that differs
opens the session again, sized by it ([World](world.md#world)); a key that is no budget: `TypeError`
(sealed, or written whole), `PHYSICS_BUDGET` from `createWorld`; a value that is no number:
`TypeError`, one past its bounds (`PHYSICS_BUDGET_RULES`): `RangeError` — each refused at the write,
by member, whole, by name or at `createWorld`, before any session reads it. Defaults
`DEFAULT_PHYSICS_BUDGET`.

| Key                  | Default                     | Bounds                                                                                                             | Takes                                       |
| -------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------- |
| `bodies`             | 16384                       | bodies                                                                                                             | whole, 1 to 16777215 (an engine id's slots) |
| `decorative`         | 1024                        | decorative bodies                                                                                                  | whole, from 0                               |
| `ragdolls`           | 8                           | ragdolls simulated at once, nearest the eye; the others let go ([Ragdolls](ragdolls-make-and-members.md#ragdolls)) | whole, from 0                               |
| `memoryBytes`        | 128 MiB                     | module memory; half holds static collision; static mesh past it refused naming `memoryBytes`                       | whole bytes, 32 MiB (the module's) to 4 GiB |
| `bodyPairs`          | 65536                       | body pairs per step                                                                                                | whole, from 1                               |
| `contactConstraints` | 32768                       | contacts per step                                                                                                  | whole, from 1                               |
| `contactEvents`      | 4096                        | contact events per step                                                                                            | whole, from 1                               |
| `threads`            | 8                           | module thread pool incl. worker, on cross-origin isolated page (1 elsewhere), ≤ logical cores minus page's own     | whole, from 1                               |
| `softVertices`       | 16384 (four 64 × 64 cloths) | all soft bodies' vertices at once                                                                                  | whole, from 0                               |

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
[FORMAT.md](../FORMAT.md)); tiles stream in around every moving body and the eye — the avatar in hand's
eyes, else the camera — up to simulation range, nearest first, within half of `budget.physics.memoryBytes`. A tile streamed out wakes nothing: a body asleep on it sleeps on where it was, for the tile's return; a mesh taken out of the scene, or its `physics` taken away, wakes what rested on it. Other format or engine-build cook:
`PHYSICS_FORMAT`; no cook: no collision. Tile or soft-body settings
the server refuses: `RESOURCE_HTTP_ERROR` on `world.physics.error`; the page's security policy
refusing them, or refusing to compile the physics module (`'wasm-unsafe-eval'`):
`RESOURCE_BLOCKED_BY_POLICY` there ([Files over HTTP](../sdk/create-a-world/files-over-http.md#files-over-http)).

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
[Camera controllers](../sdk/canvas-camera-and-teardown/camera-controllers.md#the-character-seen-from-outside)),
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
([Picking](../sdk/canvas-camera-and-teardown/picking-moving-and-saving.md#picking-moving-and-saving)).
Physics off: `PHYSICS_OFF`.

## The character

`world.controls` `'character'`
([Camera controllers](../sdk/canvas-camera-and-teardown/camera-controllers.md#camera-controllers)):
its keys, or a game's `input` in their place, and its camera at the eye or on an arm camera. Its
controller is the avatar module's ([Engine modules](../engine/modules.md), `avatar`, on by default): with
the module off, `kind = 'character'` is kept but makes no character — no body in the simulation,
no keys heard — and the camera stands where it stood, until the module runs again.

**On a moving floor.** On its feet, the body moves at each step with the floor's velocity of that
step — the kinematic moves just sent, read before it moves —, still or not, and once the bodies
stepped it is brought down onto a floor that stepped away under it (`character.cpp`
`followFloor`): it stands on a lift going down as on one going up, its speed changing or not. A
kinematic body is drawn at its node, at the frame's time, which the simulation trails
([Bodies](bodies-channels-and-joints.md#bodies)); feet on one are drawn where they stand on it,
on the body as the frame draws it, its node carried on along its last move to the frame's time
(`physicsCharacter.ts` `carried`, `kinematicMoves.ts` `drawnPose`), and the camera that follows
them with them: they neither sink into a rising lift nor float over a falling one, at any speed
and frame rate. Only a change of the floor's pace over the frame is off, under
`1.5·a·frame²` for an acceleration `a` (`platformFeet.test.ts`).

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
