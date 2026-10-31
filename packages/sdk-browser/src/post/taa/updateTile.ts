import type { Wave } from './waveOps.ts'

/** The texels a workgroup of the history update covers across: 8, the lanes' places in a tile. */
const UPDATE_TILE_ACROSS = 8

/** The lanes of a workgroup of the history update, a pixel each: a wave program's subgroup, else 64.
 *  A lane taking two pixels holds twice the registers, which the update runs slower with. */
export const updateLanesOf = (wave: Wave | undefined) => wave?.lanes ?? 64

/** The texels a workgroup of the history update covers across and down: 8 across and the lanes over
 *  8 down — the one shape the dispatch (`resolve.ts`) and the program (`resolveWgsl.ts`) both read. */
export const updateTileOf = (wave: Wave | undefined): readonly [number, number] => [
  UPDATE_TILE_ACROSS,
  updateLanesOf(wave) / UPDATE_TILE_ACROSS,
]
