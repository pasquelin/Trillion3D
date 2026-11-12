// A view of one HLOD cell's stand-in (`world.diagnostic.hlodCell`) and its check, apart from what
// the cell draws for it (`hlodSolo.ts`): the CDN core refuses a wrong view at the call, and leaves
// the drawing to the code that draws the cells.

/** One HLOD cell of the world's chain shown (`world.diagnostic.hlodCell`), a hit's `hlod` as it is
 *  (`Intersection.hlod`) or more: `cell` its rank in the chain (`WorldRoots.chain`); `level` the
 *  HLOD level of the stand-in shown — 0 an HLOD 0 cell's own rows where its actor is of a level
 *  above, any other (-1 the object itself) or none its actor —; `over` drawn over what the
 *  distance rule draws, else alone. */
export type HlodCellView = {
  /** The cell's rank in the world's chain (`WorldRoots.chain`). */
  cell: number
  /** The HLOD level of the stand-in shown (see `HlodHit.level`). */
  level?: number
  /** Whether it is drawn over what the distance rule draws, rather than alone. */
  over?: boolean
}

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
