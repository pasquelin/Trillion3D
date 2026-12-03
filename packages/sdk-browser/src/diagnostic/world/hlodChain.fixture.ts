import { CHAIN_ACTOR } from '../../../../sdk-core/src/manifest/worldRoots.ts'

const { built } = CHAIN_ACTOR

/** HLOD 0 cells 0, 1 and 2, the first two's HLOD 1 lying in cell 3, the last's and cell 3's in
 *  cell 4, a top cell of HLOD 2 actors none is built of. */
export const CELL_CHAIN = {
  parent: Int32Array.of(3, 3, 4, 4, -1),
  level: Uint8Array.of(0, 0, 0, 1, 2),
  actorLevel: Uint16Array.of(1, 1, 1, 2, 3),
  actor: Uint8Array.of(built, built, built, built, 0),
}
