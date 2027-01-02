# Physics

The page's side is [PHYSICS.md](../PHYSICS.md). Jolt Physics is built into one standalone module
behind a flat C API (`packages/physics-jolt-wasm/drivers/jolt/`, in the submodule
[Trillion3D-Physics](https://github.com/pasquelin/Trillion3D-Physics)), loaded by
`physics/joltModule.ts` and stepped by a worker (`physics/physicsWorker.ts`) on the frames' clock
(`physics/step/stepClock.ts`); the buffer layouts are `packages/sdk-core/src/physics/layout.ts`.
Everything the physics draws is drawn between two steps by one mechanism
(`physics/step/twoSteps.ts`).

The physics is a module (`sdk-core/modules/physics/descriptor.ts`, `PHYSICS_MODULE`, no parts yet;
[Modules](modules.md)). Its hooks in `session/world/worldModules.ts` start and stop the physics'
life (`PhysicsLife`, made by `createWorldPhysics` and bound with `bindPhysics`), the only callers of
`enable` (`physics/worldPhysicsState.ts`) for a switch: `world.physics.enabled` writes the page's
word on the module, and reads `wanted`, false after a fatal failure while the module stays on; a
word that switches the module on again then starts it again. Off: no session, no worker, no
WebAssembly, no code fetched (`session/host/families.ts`).

Scene queries (casts, sweeps, overlaps) are read-only: posted alone
(`session/sessionControls.ts`), answered by the worker between two steps against the last one's
bodies, never running the page's queued commands in place; those go with the frame's flush and the
steps they are for. The world a query tells (`revision`) moves with a tick that moved a body or
ran the page's commands.
