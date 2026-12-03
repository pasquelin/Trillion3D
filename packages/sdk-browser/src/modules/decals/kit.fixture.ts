// The decals' kit: what tests and tools read of the module beyond its doors — the maker of a
// decal's program, for the engine's shader texts (`gpu/core/engineShaders.decal.fixture.ts`), the
// program a decal is laid with, and its code loaded by its family, for the tests of its row of the
// pass slots.
import type { ResolvedDecal } from '../../../../sdk-core/src/scene/decal/contracts.ts'
import { isRefusal } from '../../materials/graph/kept.ts'
import { families } from '../../session/host/families.ts'
import { decalProgramOf } from './decalProgram.ts'

export { decalProgramOf, type DecalProgram } from './decalProgram.ts'

/** The program of `decal` where it compiles, else none: none either while the material graph's
 *  compiler its graph is compiled by is absent (`compileKept`) — the one the frame's walk lays it
 *  with (`walkOf`, `decalFrame.ts`). */
export function usableDecalProgram(decal: Pick<ResolvedDecal, 'graph' | 'blend'>) {
  const made = decalProgramOf(decal)
  return isRefusal(made) ? undefined : made
}

/** The decals' code, loaded by the `decals` family itself (`session/host/families.ts`), its loader
 *  taken as the kit loads, before a test serves the family its own (`servedFamily`): the code its
 *  entry names, so an entry moved turns the tests red. */
export const { load: loadDecalCode } = families.decals
