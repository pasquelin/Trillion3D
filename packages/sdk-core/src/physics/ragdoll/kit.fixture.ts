/** The ragdoll part's kit, in the core: the ragdolls' layout words, whole, for the build's tools
 *  that print them, a reflex's bounds and a ragdoll part's fixture. Test code (`*.fixture.ts`):
 *  only a test, a fixture, `bench/`, `scripts/` or `tests/` may import it
 *  (`check:module-borders`). */
export * as ragdollLayout from './ragdollLayout.ts'
export { boundedReflex } from './ragdollSpec.ts'
export { part } from './ragdollAsset.fixture.ts'
