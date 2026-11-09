/**
 * ONE HLOD CELL'S STAND-IN SHOWN, ALONE OR OVER THE REST (`world.diagnostic.hlodCell`): what the
 * view asks, what the cell draws for it and what its actor must hold.
 *
 * The cell shown draws its stand-in whatever its distance: its actor (`CELL_DRAW.hlod`), held while
 * it is shown wherever the view stands (`hlodCells.ts`); or, asked at level 0, an HLOD 0 cell
 * whose actor is of a level above — an instanced layer's, whose HLOD 0 actor is the objects
 * themselves — its own rows (`CELL_DRAW.placements`), which draw where its files are placed. Alone,
 * every other cell and every cell file draws nothing; over the rest, the distance rule draws as
 * ever beside it (`../dag/worlds/worldFollowState.ts`).
 */
import type { WorldRoots } from '../../../../sdk-core/src/manifest/worldRoots.ts'
import { CELL_DRAW } from '../dag/worlds/worldLinks.ts'

/** One HLOD cell of the world's chain shown (`world.diagnostic.hlodCell`), a hit's `hlod` as it is
 *  (`Intersection.hlod`) or more: `cell` its rank in the chain (`WorldRoots.chain`); `level` the
 *  HLOD level of the stand-in shown — 0 an HLOD 0 cell's own rows where its actor is of a level
 *  above, any other (-1 the object itself) or none its actor —; `over` drawn over what the
 *  distance rule draws, else alone. */
export type HlodCellView = { cell: number; level?: number; over?: boolean }

/** The cell `view` shows, as a follower takes it (`WorldCells.solo`): its rank, what it draws
 *  (`CELL_DRAW`) and whether over the rest; `cell` -1 for none. */
export type HlodSolo = { cell: number; draw: number; over: boolean }

/** No cell shown: the distance rule alone. */
export const NO_SOLO: HlodSolo = { cell: -1, draw: 0, over: false }

/** What cell `cell` of `chain` draws as its stand-in of HLOD level `level` (`HlodCellView`). */
export const standInDraw = (
  chain: Pick<WorldRoots['chain'], 'level' | 'actorLevel'>,
  cell: number,
  level?: number,
) =>
  level === 0 && chain.level[cell] === 0 && chain.actorLevel[cell] > 0
    ? CELL_DRAW.placements
    : CELL_DRAW.hlod

/** Whether the distance rule draws beside the cell `solo` shows: none shown, or one over it. A
 *  cell file draws only then (`../dag/worlds/worldFiles.ts`). */
export const alongside = (solo: HlodSolo) => solo.cell < 0 || solo.over

/** The word a cell draws under `solo`, `word` the distance rule's: that word beside the cell
 *  shown (`alongside`), else nothing; the cell shown its stand-in besides. */
export const soloWord = (solo: HlodSolo, cell: number, word: number) =>
  (alongside(solo) ? word : 0) | (cell === solo.cell ? solo.draw : 0)

/** Whether `n` is a whole number from `from`. */
const whole = (n: unknown, from: number) => Number.isInteger(n) && (n as number) >= from

/**
 * `view` as the world keeps it (`world.diagnostic.hlodCell`): a copy of its fields, `null` for
 * none.
 * @throws TypeError naming the field when `cell` is not a whole number from 0, `level` one from
 * -1, or `over` not a boolean.
 */
export function hlodCellView(view: HlodCellView | null | undefined): HlodCellView | null {
  if (view === null || view === undefined) return null
  const { cell, level, over } = view
  const bad = !whole(cell, 0)
    ? ['cell', 'a whole number from 0']
    : level !== undefined && !whole(level, -1)
      ? ['level', 'a whole number from -1']
      : over !== undefined && typeof over !== 'boolean'
        ? ['over', 'a boolean']
        : undefined
  if (bad) throw new TypeError(`world.diagnostic.hlodCell.${bad[0]}: ${bad[1]}`)
  return { cell, ...(level !== undefined && { level }), ...(over !== undefined && { over }) }
}
