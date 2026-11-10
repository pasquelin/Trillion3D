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

| `world.controls.kind` | Motion | Gestures |
| - | - | - |
| `'orbit'` | around `pivot` (else `target`), up kept | drag turns, secondary drag or two fingers pan, wheel/pinch zoom |
| `'fly'` | 6 degrees of freedom | `W`/`S`, `A`/`D`, `R`/`F`, arrows, `Q`/`E` roll, drag looks |
| `'firstPerson'` | pointer-locked walk | pointer turns, `W`/`S`/`A`/`D`, `Space`/`Shift` |
| `'character'` | body that walks, jumps, falls | pointer turns, `W`/`S`/`A`/`D`, `Space` jumps |
| `'vehicle'` | drives `world.controls.vehicle` | `W` throttle, `S` brake, `A`/`D` steer, `Space` handbrake |
| `'trackball'` | free spin, roll | drag spins, secondary drag pans, wheel zooms |
| `'panZoom'` | planar | drag slides, wheel/pinch zoom, arrows pan |
| `'none'` (default) | host poses camera | none |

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

`armLength` above 0 (0, first person, by default) puts the camera on a spring arm behind the eye
(Unreal's `SpringArm`): the pointer turns it round the body, the keys walk where it looks.
`armOffset` (`[right, up, back]` m in the arm's frame) looks over a shoulder; `armPitch` (`null`:
the head's) holds the arm's pitch, a top view (`lookSpeed = 0` holds its yaw too). With physics
`armCollision` (true) sweeps a sphere of `armProbeRadius` (0.12 m) from the eye to the camera in the
`camera` channel, through the body, and stops the camera where it is blocked, as the last sweep
answered between two frames. `armLagSpeed` (0; Unreal's lag is 10) eases the pivot after the eye,
at most `armLagMaxDistance` (0: no bound) behind. `world.controls.feet` reads where the body is
drawn; a camera the page moves still puts the body's eye there (`controlsArm.test.ts`).

```js
world.controls = 'character'
world.controls.armLength = 4 // third person
world.controls.armLagSpeed = 10
world.controls.armPitch = -Math.PI / 3 // or a top view
```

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
`NO_VEHICLE`. The camera does not follow: move it in `world.beforeFrame`
([Loop](../loop.md#loop)), never `onFrame`.
