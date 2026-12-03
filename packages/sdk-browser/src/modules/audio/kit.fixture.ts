/**
 * The audio's kit: what the tests, the benches and the tools outside the module read of it beyond
 * its other doors — a world's sound in Node over the fake context (`audioWorld`), a buffer of so
 * many seconds, the platform's buffer a page makes (`PageBuffer`), and the reverb's distances the
 * objects' defaults are checked against. Test code (`*.fixture.ts`): no bundle and no production
 * gate reads it, and only a test, a fixture, `bench/`, `scripts/` or `tests/` may import it
 * (`check:module-borders`).
 */
export { audioWorld } from './audioWorld.fixture.ts'
export { PageBuffer, seconds } from './fakeAudio.fixture.ts'
export { reverbDistances } from './attenuation.ts'
