# Physics

The page's side is [PHYSICS.md](../PHYSICS.md). Jolt Physics is built into one standalone module
behind a flat C API (`packages/physics-jolt-wasm/src/`), loaded by `physics/joltModule.ts` and
stepped by a worker (`physics/physicsWorker.ts`) on the frames' clock (`physics/step/stepClock.ts`);
the buffer layouts are `packages/sdk-core/src/physics/layout.ts`. Everything the physics draws is
drawn between two steps by one mechanism (`physics/step/twoSteps.ts`).

Scene queries (casts, sweeps, overlaps) are read-only, as the reference engine's are: posted alone
(`session/sessionControls.ts`), answered by the worker between two steps against the last one's
bodies, never running the page's queued commands in place; those go with the frame's flush and the
steps they are for. The world a query tells (`revision`) moves with a tick that moved a body or
ran the page's commands.
