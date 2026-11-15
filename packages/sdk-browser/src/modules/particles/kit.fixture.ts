/** The particles' kit, in the browser: what the tests and the GPU proofs outside the module read of
 *  it beyond its other doors — the draw's words and blends, the targets a pool draws into, and a
 *  batched world of pools on the whole fake device. The step's and the draw's internals are in
 *  `gpu/`'s kit, which the fake device's own files read: none of what it re-exports reaches the
 *  whole device (`tests/kit/fakeDevice/fakeDevice.ts`), which loads the SDK's module. Test code
 *  (`*.fixture.ts`): only a test, a fixture, `bench/`, `scripts/` or `tests/` may import it
 *  (`check:module-borders`). */
export { BLENDS, DRAW, DRAW_FLOATS, writeDrawWords, writeViewAxes } from './drawWords.ts'
export { particleTargets } from './particleTargets.ts'
export { BATCHED, instancesOf, placeOf } from './gpu/batchedWorld.fixture.ts'
