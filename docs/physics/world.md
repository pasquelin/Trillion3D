# World

Part of [Physics](../PHYSICS.md).

`createWorld(canvas, { physics: { gravity, budget, simulationRange, step, restitutionThreshold, penetrationSlop, gpuDebris } })`;
each is also a live `world.physics` property, `step` as `fixedStep`, but `gpuDebris`, read once
([Debris on the GPU](soft-bodies-budgets-models-and-character.md#debris-on-the-gpu)).

| `world.physics.`       | Type                                                                                                                                                                                  | Default                      | Refusal                                             |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- | --------------------------------------------------- |
| `enabled`              | boolean: the page's word on the `physics` module; reads false after a fatal `error` (the module still on), and written `true` starts it again                                         | `createWorld`'s `physics`    | —                                                   |
| `gravity`              | live vector, or `'earth'`, `'moon'`, `'mars'`, `'none'`                                                                                                                               | `'earth'`                    | —                                                   |
| `paused`               | boolean                                                                                                                                                                               | `false`                      | —                                                   |
| `step(steps)`          | stands it still, then the next frames take `steps` fixed steps (1 by default), a frame's catch-up at most each; a world at rest takes none                                            | —                            | not a whole number from 1: `RangeError`             |
| `timeScale`            | number: 0.25 slow motion, 0 still                                                                                                                                                     | 1                            | negative/infinite: `RangeError`                     |
| `simulationRange`      | metres around camera where bodies simulate                                                                                                                                            | `null`: follows `camera.far` | not `null` or finite > 0: `RangeError`              |
| `fixedStep`            | seconds of one fixed step (the option `step`); the next step takes it, in place (below)                                                                                               | 1/60                         | not finite > 0: `RangeError`                        |
| `restitutionThreshold` | m/s²: a landing slower than it × the step does not bounce; the next step reads it (`jolt_restitution`, Jolt's `mMinVelocityForRestitution`), no body made again                       | 10                           | negative/infinite: `RangeError`                     |
| `penetrationSlop`      | metres bodies sink into each other before contacts push them apart: a ragdoll's part, a cast or pressed body rests this deep; the next step reads it (`jolt_penetration_slop`)        | 0.005, the module's own      | not 0 to 0.1: `RangeError`                          |
| `budget`               | the envelopes, live (`world.budget.physics`, [Budgets](soft-bodies-budgets-models-and-character.md#budgets)); written whole, the keys given over the current ones, one session opened | `DEFAULT_PHYSICS_BUDGET`     | not an object: `TypeError`; key, value: see Budgets |
| `water`                | `{ level, waves, density, linearDrag, angularDrag, current }` or `null`                                                                                                               | `null`                       | wave out of range: `RangeError`                     |
| `stats`, `error`       | read only                                                                                                                                                                             | —                            | —                                                   |
| `onStep(hook)`         | `hook(step, dt)` on the page at each fixed step, in order; returns what removes it (below)                                                                                            | —                            | not a function: `TypeError`                         |
| `stepDelay`            | read only: steps between the step a hook runs at and the state it reads                                                                                                               | 5                            | —                                                   |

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
unlinks. The surface runs with the physics off too, on the world's clock, and goes on unbroken as the
physics turns on or off; `paused` and `timeScale` hold and slow it either way.

```js
world.physics.water = {
  level: 0,
  waves: [{ direction: [1, 0.25], wavelength: 44, amplitude: 0.55, steepness: 0.3 }],
}
sea.waves = world.physics.waterSurface
```
