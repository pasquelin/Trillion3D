/** The batched world's kit: the pools the batched step's proofs run, and where each one's
 *  instances and place stand, read on a GPU by `tests/gpu/particles/batched-step.gpu.ts`. Its world
 *  runs on the whole fake device (`tests/kit/fakeDevice/fakeDevice.ts`), which loads the SDK's
 *  module and the scene's files: a door of its own, which no other reader's import pulls in. Test
 *  code (`*.fixture.ts`): only a test, a fixture, `bench/`, `scripts/` or `tests/` may import it
 *  (`check:module-borders`). */
export { BATCHED, instancesOf, placeOf } from './batchedWorld.fixture.ts'
