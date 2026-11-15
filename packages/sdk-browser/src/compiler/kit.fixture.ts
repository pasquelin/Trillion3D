/** The browser compiler's kit: a world of its own modules whose scene a node may hang under, for
 *  the tests outside the module that fit a ragdoll in it. Test code (`*.fixture.ts`): only a test,
 *  a fixture, `bench/`, `scripts/` or `tests/` may import it (`check:module-borders`). */
export { compilerWorld } from './compilerWorld.fixture.ts'
