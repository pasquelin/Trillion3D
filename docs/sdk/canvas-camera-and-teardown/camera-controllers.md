# Camera controllers

`world.controls` writes the camera pose from canvas input:

```js
const world = createWorld('viewer', { controls: 'orbit' }) // at creation
world.controls.kind = 'fly' // switch live
world.controls.enabled = false // pause input
world.controls.target.set(0, 1, 0) // orbit pivot
```

Controllers follow `world.camera` when replaced; setting `kind` releases the current one and builds
the next. `firstPerson` is the character's head without a body.

A press on the canvas under `'firstPerson'`, `'character'` or `'pawn'` asks the pointer lock. It is
the canvas's, not the controller's: `possess`, `unpossess` and `kind` keep it, with no
`pointerlockchange`; only `enabled = false`, `dispose()`, the page's `document.exitPointerLock()` or
the viewer's Escape end it.

| `world.controls.kind` | Motion                                         | Gestures                                                            |
| --------------------- | ---------------------------------------------- | ------------------------------------------------------------------- |
| `'orbit'`             | around `pivot` (else `target`), up kept        | drag turns, secondary drag or two fingers pan, wheel/pinch zoom     |
| `'fly'`               | 6 degrees of freedom                           | `W`/`S`, `A`/`D`, `R`/`F`, arrows, `Q`/`E` roll, drag looks         |
| `'firstPerson'`       | pointer-locked walk                            | pointer turns, `W`/`S`/`A`/`D`, `Space`/`Shift`                     |
| `'character'`         | body that walks, jumps, falls                  | pointer turns, `W`/`S`/`A`/`D`, `Space` jumps                       |
| `'vehicle'`           | drives `world.controls.vehicle`                | `W` throttle, `S` brake, `A`/`D` steer, `Space` handbrake           |
| `'pawn'`              | the pawn `possess` took, its camera on its arm | its vehicle's keys, or `W`/`S`/`A`/`D`, `Space`, `C` to its `drive` |
| `'trackball'`         | free spin, roll                                | drag spins, secondary drag pans, wheel zooms                        |
| `'panZoom'`           | planar                                         | drag slides, wheel/pinch zoom, arrows pan                           |
| `'none'` (default)    | host poses camera                              | none                                                                |

All publish `object.position`, `addEventListener('change')` (fires when the pose moved),
`removeEventListener` and `dispose()`; the three with a pivot add `target`, `minDistance`,
`maxDistance`, `enableZoom`, `enablePan` (`true`; kept across `kind`) and `update()` (clamps a pose
the host wrote).

## Gestures, pivot and held flight

`world.controls.gestures` (`null`, the controller's own) maps each gesture of the orbit, the
trackball and the pan-zoom to the presses that start it: `rotate` (turn about the pivot), `pan`,
`dolly` (drag toward `target` and back: up or right nearer, a surface's height about twenty wheel
notches) and `fly` (the orbit's alone). Each is a list of chords: `button` (`PointerEvent.button`: 0
left, 1 middle, 2 right; absent, any) and `alt`, `shift`, `ctrl`, `meta` (`true` held, `false` not,
absent either). A press takes the gesture of the most constrained chord it matches — the one naming
the most of its button and modifiers, as Unreal's chord that adds a modifier masks the other: with
`rotate: [{ button: 1 }]` and `pan: [{ button: 1, shift: true }]`, Shift + middle pans —, chords as
constrained in the order `dolly`, `fly`, `rotate`, `pan`, and keeps it till its button is let go; one
that matches none does nothing. A table that is not one, or a `pivot` that is no point, is refused by
name when it is set. The table is kept across `kind`.

While a `fly` press is held the drag turns the view about the eye and `W`/`S`, `A`/`D`, `E`/`Q` move
eye and target together at `movementSpeed` (world units a second, `1`); let go, the orbit turns about
its pivot again and the keys are the page's.

`world.controls.pivot` (`null`, the target) is the point the orbit turns about apart from `target`:
eye and target turn rigidly about it, the target kept on the line of sight, within the polar and
azimuth limits. `pivotAtPointer` (`false`) sets it at each press to the point under the pointer
(`null` over nothing). A GPU ray is never answered at once, so the world casts one under the pointer
while it moves with no button held (one in flight) and the press takes the last answer; off, no ray
is cast.

```js
world.controls.kind = 'orbit'
world.controls.gestures = {
  rotate: [{ button: 0, alt: true }], // the reference editor's Alt + left orbits
  dolly: [{ button: 2, alt: true }], // Alt + right dollies
  pan: [{ button: 1 }], // middle pans
  fly: [{ button: 2, alt: false }], // right held flies, W A S D E Q
}
world.controls.pivotAtPointer = true // turn about what was under the pointer at the press
world.controls.pivot = new Vector3(0, 1, 0) // or a point of the page's own
```

## The character's body

`'character'`: upright capsule, `HUMAN_BODY` values (0.34 m radius, 1.76 m, 6 m/s walk, 4.2 m/s
jump, 44.765° slopes, 0.45 m steps, 100 kg, 250 N push), each a `world.controls` setting. The
physics' virtual character ([PHYSICS.md](../../PHYSICS.md)): needs `physics: true`; pushes bodies
with at most `pushStrength` N; level = `mesh.physics = 'static'`. Until physics runs it hears no
key.

Drive (`characterDrive.ts`):

- Floor: `groundFriction` (8/s), `maxAcceleration` up to `walkSpeed` (6 m/s); no key: braked by
  friction and `brakingDecelerationWalking` (20.48 m/s²).
- Air: `fallingLateralFriction` 0, `brakingDecelerationFalling` 0; `airControl` 0.05 (doubled under
  `airControlBoostVelocityThreshold` 0.25 m/s); `terminalVelocity` 40 m/s.
- One jump from a floor per landing (`jumpMaxCount` 1, `jumpMaxHoldTime` 0); none in the air or
  after walking off an edge.
- At most four physics steps a frame (`MAX_CATCH_UP_STEPS`).

## The character's modes

Walks, falls, swims where `world.physics.water` carries it, flies while `flying` is set
(`controls.mode`). `canCrouch` (false): C crouches to `crouchedHeight` (0.8 m) at `crouchedSpeed`;
`canSwim` (true), `swimSpeed` (3 m/s), `flySpeed` (6 m/s), `buoyancy` (1), `fluidFriction` (0.3),
`maxAcceleration` (20.48 m/s²); in a fluid it goes where the head looks, Space up, C down
([PHYSICS.md](../../PHYSICS.md#movement-modes)).

```ts
world.controls = 'character'
world.controls.canCrouch = true
world.controls.flying = true // the body flies; false lets it fall
```

## The character's input

`world.controls.input` (`CharacterControlInput`, `null` by default) is read at each update in place
of the keys: W, Space and C are unheard while it is set, `null` hands them back. `forward`, `right`
(a stick, along the head's yaw) and `wishX`, `wishZ` (along the world's axes, Unreal's
`AddMovementInput`) add, cut to a length of 1; shorter is an analog walk (`minAnalogWalkSpeed`).
`jump` jumps as it turns true and, held, keeps a `jumpMaxHoldTime` jump; `crouch` crouches; `up`
rises or sinks in a fluid (else `jump` and `crouch` do). Setting one that asks anything wakes a
still world; written in place, it is read at the next update (`controlsInput.test.ts`).

```js
const input = { forward: 0, right: 0, jump: false }
world.controls.input = input
world.beforeFrame(() => {
  const pad = navigator.getGamepads()[0]
  if (!pad) return
  ;[input.right, input.forward] = [pad.axes[0], -pad.axes[1]]
  input.jump = pad.buttons[0].pressed
})
```

## The character seen from outside

The camera stands on the engine's one spring arm (Unreal's `USpringArmComponent`), the character's
and every pawn's (`SPRING_ARM_SCHEMA`, `trillion3d/llm`, lists each field). `armLength` above 0 (0,
first person, by default) stands it behind the arm's origin: the pointer turns it round the body,
the keys walk where it looks. The origin is the eye, or `armPivot` (`[x, y, z]` m in the body's
frame: its feet turned by the look's yaw alone, so a point before the eyes stays there whatever the
pitch, lowered on a crouch as the eye is), or a node `armParent` hangs it from (a bone,
`model.bone('head')`, read where the frame's animation left it; taken out of the world, the arm falls
back to the body, as Unreal moves a destroyed parent's children up), moved by `armTargetOffset` in
the world. `armOffset` (Unreal's `SocketOffset`, `[right, up, back]` m in the arm's frame) looks
over a shoulder, in first person too. A write that is not a setting — a point of other than three
finite numbers, a parent that is not a node, a number past the bound `SPRING_ARM_SCHEMA` publishes
(`armLength`, `armProbeRadius`, `armLagSpeed`, `armLagMaxDistance`, `armRotationLagSpeed` below 0,
`armLagMaxTimeStep` below 1/200) — is refused with a `TypeError`, nothing changed, by a write as by
`possess`; a point is kept as a copy, so the page's own array is its own.

The arm turns as the look (`armFollowsLook`, Unreal's `bUsePawnControlRotation`: the character's
default) or as its parent, axis by axis: `armInheritPitch`, `armInheritYaw`, `armInheritRoll`
(true) hold an axis not inherited level, facing −z, upright; `armPitch` (`null`) holds the pitch at
a number, a top view. With physics `armCollision` (true) sweeps a sphere of `armProbeRadius`
(0.12 m) from the origin to the camera in `armProbeChannel` (`'camera'`), through the
character's capsule or every body under a pawn's node (Unreal ignores the arm's owner), and
stops the camera where it is blocked, as the last sweep answered between two frames; an arm of no
length sweeps nothing.

`armLag` (false) lags the origin by `armLagSpeed` (10, Unreal's `CameraLagSpeed`, `VInterpTo`), at
most `armLagMaxDistance` (0: no bound) behind; `armRotationLag` (false) lags the turn by
`armRotationLagSpeed` (10, `QInterpTo`); both live a long frame in sub-steps of `armLagMaxTimeStep`
(1/60 s, at least 1/200) while `armLagSubstepping` (true), as Unreal does: each sub-step chases a
target running from where the lag held it to where it is wanted. Both lag in first person too, as
Unreal's at a `TargetArmLength` of 0, and a lag turned on starts from where the arm stood the frame
before. `armDrawLagMarkers` draws the origin (green), the lagged origin (yellow) and the line
between (red while held) through the world's guides. What a frame of the arm branches on is worked
out when a setting is written, never in a frame. `world.controls.feet` reads where the body is drawn; a camera the page moves still
puts the body's eye there (`controlsArm.test.ts`, `springArm.test.ts`, `springArmLag.test.ts`).

```js
world.controls.kind = 'character'
world.controls.armLength = 4 // third person
world.controls.armLag = true
world.controls.armPitch = -Math.PI / 3 // or a top view
world.controls.armParent = model.bone('head') // or a camera on the head
```

## The character's first-person camera

First person is the same arm at `armLength` 0: the camera stands at the arm's origin and the look
turns it alone (`armFollowsLook`), and an arm of no length sweeps nothing, as Unreal's arm traces
nothing at a `TargetArmLength` of 0. That is Unreal's first-person template: a camera on the
first-person mesh's `head` socket, turning as the look (`bUsePawnControlRotation`), with no spring
arm. With no other setting the origin is the eye, on the body's axis, inside a model's head. Two
settings stand it elsewhere, each read where the frame drew the body, and `armOffset`
(`[0, 0, 0]`) is best left at none: it turns with the pitch, under the eye looking down.

- **Before the eyes**: `armPivot`, a point of the body's frame turned by the look's yaw alone —
  `[0, 1.52, -0.12]` stands 12 cm before the default eye. Looking down turns the camera, never moves
  it: it does not enter the head, and it lowers with a crouch as the eye does.
- **On a bone**: `armParent` a bone of the character's model (`model.bone('head')`), `armPivot` a
  point in that bone's frame, scaled as the bone is (Unreal's camera's relative location to the
  socket): the camera rides the head's nod and sway of this frame's clips — the world places it
  after the clips and the physics —, the look still turning it alone.

```js
world.controls.kind = 'character' // first person: armLength 0, following the look
world.controls.armPivot = [0, 1.52, -0.12] // before the eyes, whatever the pitch
// or on the head as the clips move it, the point before the eyes in the head bone's frame
world.controls.armParent = model.bone('head')
world.controls.armPivot = [0, 0.05, -0.12]
```

The template also draws the character's own body apart, by three settings; the engine holds two of
them ([object
switches](../material-graph/world-position-offset.md#world-position-offset-and-object-switches)):
the body hidden from its owner's view, its shadow kept (`firstPersonWorldSpaceRepresentation` on the
body's model, Unreal's `SetOwnerNoSee` with `WorldSpaceRepresentation`), and the arms and the weapon
drawn as first-person ones (`firstPerson`, Unreal's `FirstPerson` primitive type). The third is not
in the engine: Unreal draws the first-person primitives at a field of view of their own
(`FirstPersonFieldOfView`, 70°) and pressed toward the camera (`FirstPersonScale`, 0.6), so they
never enter a wall; here they are drawn at the camera's field of view and their own size.

## The character's gravity

Gravity is `world.physics.gravity` times `world.controls.gravityScale` (1; 0 floats the body),
live: a jump's rise (apex of a given `jumpSpeed`) and the fall follow it. Only the vertical
component counts: a body stands upright on its world's up, so a sideways part pulls it down by `y`
alone.

```js
world.physics.gravity = 'moon' // the body rises and falls under 1.62 m/s²
world.controls.gravityScale = 0.5 // and feels half of it
```

## Vehicles

`'vehicle'` maps keys to a `VehicleInput` (`throttle`, `brake`, `steer`, `handbrake`) for
`world.controls.vehicle.drive(input)`; any object with `drive` works (`vehicle.car`,
[PHYSICS.md](../../PHYSICS.md#vehicles)). `kind = 'vehicle'` while `vehicle` is `null` throws
`NO_VEHICLE`. The camera does not follow: possess the vehicle as a pawn for a camera on its arm
(below), or move it in `world.beforeFrame` ([Loop](../loop.md#loop)), never `onFrame`.

## Pawns: what the player takes in hand

`world.controls.possess(target)` (Unreal's `APlayerController::Possess`) takes `'character'` or a
pawn (`Pawn`): a `body` the camera's arm follows where the frame draws it, and what hears the
player — a `vehicle` (`drive(VehicleInput)`: `W` throttle, `S` brake, `A`/`D` steer, `Space`
handbrake), or the page's `drive(input, delta)` (`PawnInput`: `forward`, `right`, `up`, `jump`,
`crouch` from the keys), or neither. `world.controls.input` reaches it in the keys' place (a
vehicle reads `forward` as throttle and, below 0, brake). Its camera stands on its own arm,
`pawn.arm` over Unreal's defaults (3 m, turning as the body, no lag), read when first taken; while it
is in hand `world.controls.arm…` reads and writes it, and its look starts as the body is turned.
One at a time: taking another lets the first go — its pedals or its move released, then
`onUnpossessed`, as Unreal's `APawn::UnPossessed` drops the input before its event —, then
`onPossessed` on the new one; `unpossess()` gives the controls back to the kind in place before the
first `possess`, a character let go standing where it was (the character in hand is kept as it is).
A new world camera keeps the character, in hand or let go, where it stood, and a pawn in hand its
keys, its look and its arm: each places the new camera.
A `possess`, an `unpossess` or a `kind` written applies at its call and is refused there
(`INVALID_PAWN`, `NO_VEHICLE`, `NO_PAWN`). Each callback reads what Unreal's `GetPawn()` reads at
that point: inside `onUnpossessed` the pawn let go is still `world.controls.pawn`, inside
`onPossessed` the one taken is, and an arm written there is its own. A change asked from a callback
applies once the change under way and its callbacks are through — refused at its call against the
hand it will apply to —, so the last asked wins, as Unreal's game mode respawns on its own tick,
never inside `UnPossessed`: `onUnpossessed = () => world.controls.possess(spawn())` puts the new
pawn in hand, once per death. Each pawn told `onPossessed` is told `onUnpossessed` once; once
`world.controls` is disposed — from a callback too — nothing is taken nor told taken. What a page's
callback the controls call throws — `onPossessed`, `onUnpossessed`, a pawn's or a vehicle's
`drive`, `onLand`, `onJump` — is reported on `world.diagnostic.error`, never the end of the change,
the step, the release or the dispose that called it. A pawn whose body leaves the world while in hand is let go as
`unpossess()` lets it go (Unreal's `DetachFromControllerPendingDestroy`), to `'none'` when the kind
before cannot be made again (`NO_VEHICLE`).
The character taken again looks level at its body's turn, as `Possess` sets the control rotation to
the actor's. A `possess` inside a frame — from a pawn's `drive`, from `onLand`, from a mixer's event
— takes effect at the next: the camera stands where it stood, place and turn, until the new pawn's
first step has set it up, the character taken back included. The physics streams its tiles around the pawn in hand (Unreal's streaming source, its
view target's eyes: the character's eye, a pawn's body), else around the camera; one taken inside
a frame from its first step, the eyes before held until then — never a character not yet set up. `kind` reads `'pawn'`, `pawn` the one in
hand; `kind = 'pawn'` with none throws `NO_PAWN`, a target with no node `body` `INVALID_PAWN`. The
character's and the pawns' controllers are a family of its own, fetched by the first world that
plays one (`controlsPawn.test.ts`): a `possess` before it has come is taken at the call as after —
`world.controls.pawn` reads it, an arm written then is that pawn's —, its controller made at the
first frame once the family has come, a frame asked as it comes. No frame waits for it nor asks
it: the world draws on meanwhile, the camera where it stands; a session opening while the controls
wait for it loads it with its scene. A try that fails is told on `world.diagnostic.error`
(`FAMILY_LOAD_FAILED`), once a try, and the controls wait on. The family is tried again, ten
seconds after the failure at the soonest, as the page asks for the character or a pawn again —
`kind`, `possess`, `unpossess` —, as it sets `world.camera` while the controls wait, or as a
session opens while they do; possessing the one in hand again changes nothing. A world that never
plays one fetches and steps none of it.

They are the pawn module's ([Engine modules](../modules.md), `pawn`, on by default). A world that
switches it off (`world.modules.set('pawn', false)`) still takes a `kind` and a `possess` at the
call — the pawn told `onPossessed`, `world.controls.pawn` reading it, its arm's settings kept — but
makes no controller of the character nor of a pawn, and neither fetches nor waits for their family:
the camera stands where it stood and a session opens without it. Switched off while one plays, the
controller is given back — its keys and pointer off the canvas, a pawn's input released and its
arm's sweep given back, the character let go while a pawn was in hand disposed —, the pawn staying
in hand, told nothing; switched on again, the controller is made again as if taken then, its first
frame asked. Any other controller is left as it is.

```js
const car = vehicle.car(chassis, { wheels })
world.controls.possess({ body: chassis, vehicle: car, arm: { armLength: 6, armLag: true } })
world.controls.armInheritRoll = false // the car's own arm
world.controls.unpossess() // back to the controls before
```
