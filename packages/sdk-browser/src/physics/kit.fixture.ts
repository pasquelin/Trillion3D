/**
 * The physics' kit, in the browser: what the tests, the fixtures, the benches and the build's
 * generators outside the module read of it beyond its other doors — the WebAssembly host and its
 * threads, the placer of its bodies' rows, the world's physics state, and the module's own fixtures (a world's physics alone, a fake worker, a started
 * module, height fields and records). A part's own fixtures and internals are in that part's kit,
 * so reading one part loads no other. Test code (`*.fixture.ts`): no bundle and no production gate
 * reads it, and only a test, a fixture, `bench/`, `scripts/` or `tests/` may import it — a build
 * generator (`scripts/build/`) for its fixtures alone (`check:module-borders`).
 */
export { openJolt, startJolt } from './joltModule.ts'
export { runJoltThread, type JoltThreadStart } from './joltThreads.ts'
export { createPosePlacer } from './placer.ts'
export { physicsState } from './worldPhysicsState.ts'
export { worldPhysicsAlone } from './worldPhysics.fixture.ts'
export { fakePhysicsWorld, idleTick, poseRecord } from './worker.fixture.ts'
export { standCharacter, startModule } from './module.fixture.ts'
export { fieldModule, fieldOf, shape } from './heightField.fixture.ts'
export { body } from './records.fixture.ts'
export { hasBody, type Bodied } from './bodies/bodied.ts'
