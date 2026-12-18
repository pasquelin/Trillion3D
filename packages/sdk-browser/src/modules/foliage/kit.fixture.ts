/**
 * The foliage's kit: what the tests outside the module read of it beyond its other doors — the
 * module's word on a world turned as its life turns it (`turnFoliage`), for a test that holds no
 * world's modules. Test code (`*.fixture.ts`): no bundle and no production gate reads it, and only a
 * test, a fixture, `bench/`, `scripts/` or `tests/` may import it (`check:module-borders`).
 */
export { turnFoliage } from './world/word.ts'
