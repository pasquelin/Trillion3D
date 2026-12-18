import type { TileKey } from './page/pageTable.ts'

/** The tiles a row of the test textures' first level holds. */
const ROW = 32

/** The `i`-th tile of slot 0's first level, row by row, `ROW` tiles a row: the tiles the atlas
 *  tests place in turn. */
export const levelZeroTile = (i: number): TileKey => ({
  slot: 0,
  level: 0,
  tx: i % ROW,
  ty: Math.floor(i / ROW),
})
