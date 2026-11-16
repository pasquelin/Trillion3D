// The decals' kit: what tests and tools read of the module beyond its doors — the maker of a
// decal's program, for the engine's shader texts (`gpu/core/engineShaders.decal.fixture.ts`), and
// its code loaded by its family, for the tests of its row of the pass slots.
import { families } from '../../session/host/families.ts'

export { decalProgramOf, usableDecalProgram, type DecalProgram } from './decalProgram.ts'

/** The decals' code, loaded by the `decals` family itself (`session/host/families.ts`), its loader
 *  taken as the kit loads, before a test serves the family its own (`servedFamily`): the code its
 *  entry names, so an entry moved turns the tests red. */
export const { load: loadDecalCode } = families.decals
