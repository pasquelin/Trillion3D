// The decals' kit: what tests and tools read of the module beyond its doors — the maker of a
// decal's program, for the engine's shader texts (`gpu/core/engineShaders.decal.fixture.ts`), and
// its code loaded as its family loads it, for the tests of its row of the pass slots.
export { decalProgramOf, type DecalProgram } from './decalProgram.ts'

/** The decals' code, as the `decals` family loads it (`session/host/families.ts`). */
export const loadDecalCode = () => import('./decalCode.ts')
