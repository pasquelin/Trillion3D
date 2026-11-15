/** The hair strands' file's kit: what the GPU proofs of the strands (`tests/gpu/hair/`) read of its
 *  reader — the file parsed and its result's type — and the writer of a file of given groups they
 *  draw. The strands' passes in the browser read the reader directly, inside the module. Test code
 *  (`*.fixture.ts`): only a test, a fixture, `bench/`, `scripts/` or `tests/` may import it
 *  (`check:module-borders`). */
export { parseHairStrands, type HairStrands } from './hairStrandsFile.ts'
export { hairStrandsFixture } from './hairStrandsFile.fixture.ts'
