/** The particles' kit, in the browser: what the tests and the GPU proofs outside the module read of
 *  it beyond its other doors — the draw’s words and blends, the targets a pool draws into, and a set of pools with no world. The
 *  step's and the draw's internals are in `gpu/`'s kit, which the fake device's own files read, and
 *  the batched world, which runs on the whole fake device, in `batched/`'s: none of what this door
 *  or `gpu/`'s re-exports reaches the whole device (`tests/kit/fakeDevice/fakeDevice.ts`). Test
 *  code (`*.fixture.ts`): only a test, a fixture, `bench/`, `scripts/` or `tests/` may import it
 *  (`check:module-borders`). */
export { BLENDS, DRAW, DRAW_FLOATS, writeDrawWords, writeViewAxes } from './drawWords.ts'
export { particleTargets } from './particleTargets.ts'
export { particleSetOf } from './particleSet.fixture.ts'
