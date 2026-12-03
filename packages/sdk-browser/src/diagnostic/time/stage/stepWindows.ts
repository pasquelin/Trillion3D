import { createWorst } from './stageRings.ts'
import type { CpuStepSummary, CpuStepWindow } from './profiler.ts'
import { rowAt, type RowRing } from '../../rowRing.ts'
import { openRowWindow, type RowSpan } from '../../rowWindow.ts'
import { timeStat } from '../../../../../sdk-core/src/diagnostic/frameWindow.ts'
import { cpuClockResolutionMs } from '../stopwatch.ts'

/** Rows a window reads its bounds from: `ring`'s rows, each one's bounds from word `at`; `release`
 *  gives the rows back once the window closes. Every window reads the world's record of the
 *  frame's time (`../record.ts`), where each frame files its bound row: one ring for all, which
 *  `keeps` tells the window's rows in (its session's, those filed for a profile), every row
 *  without; a `profiled` window ranks only the images filed for a profile. */
export type StepRows = {
  ring: RowRing<Float64Array>
  at: number
  release?: () => void
  keeps?: (rows: Float64Array, row: number) => boolean
  profiled?: boolean
}

/** The shape of the filed rows: the bound names, and the scratch column and row list. */
interface RowShape {
  names: readonly string[]
  column: number[]
  kept: number[]
}

/** Where each bound row of `span` still in `source` starts that the window keeps
 *  (`StepRows.keeps`) and that holds a bound (a frame that filed none is all `NaN`), into
 *  `shape.kept`. */
function keptRows(source: StepRows, { first, count }: RowSpan, shape: RowShape) {
  const { ring, at, keeps } = source,
    rows = ring.rows!,
    { kept } = shape
  kept.length = 0
  for (let i = 0; i < count; i++) {
    const row = rowAt(ring, first + i)
    if (keeps && !keeps(rows, row)) continue
    for (let c = 0; c < shape.names.length; c++)
      if (Number.isFinite(rows[row + at + c])) {
        kept.push(row + at)
        break
      }
  }
  return kept
}

/** Each bound's time over the bound rows `kept` (`timeStat`, one clock step its bound). A bound an
 *  image did not file (`NaN`) is left out of its statistic; a bound no image filed is `null`,
 *  never zero. */
function stepQuantiles(rows: Float64Array, kept: readonly number[], shape: RowShape) {
  const { names, column } = shape
  const clockMs = cpuClockResolutionMs()
  const steps: CpuStepSummary['steps'] = {}
  for (let c = 0; c < names.length; c++) {
    column.length = 0
    for (const row of kept) if (Number.isFinite(rows[row + c])) column.push(rows[row + c])
    steps[names[c]] = timeStat(column, clockMs)
  }
  return steps
}

/** What drops `table` from `tables` once its window closes (`openRowWindow`'s `onClose`), and
 *  gives its rows back: made here, apart from the window, so it holds neither the window nor its
 *  holder. */
const dropTable = (tables: WorstTable[], table: WorstTable, release?: () => void) => () => {
  tables.splice(tables.indexOf(table), 1)
  release?.()
}

/** A window's slowest images, and whether it ranks only the images filed for a profile. */
type WorstTable = { worst: ReturnType<typeof createWorst>; profiled: boolean }

/** Opens a window over the images `source` files from now on, with slowest images of its own;
 *  `passive`, it holds the rows open for no one (`openRowWindow`). */
function openStepWindow(
  tables: WorstTable[],
  shape: RowShape,
  worstCount: number,
  source: StepRows,
  passive: boolean,
): CpuStepWindow {
  const { names } = shape
  const worst = createWorst(names.length, worstCount),
    table = { worst, profiled: !!source.profiled }
  tables.push(table)
  // A closed window's slowest images are no longer kept, closed by its holder or once collected:
  // nothing of it runs per image.
  const window = openRowWindow(source.ring, dropTable(tables, table, source.release), passive)
  const reset = () => {
    window.take()
    worst.clear()
  }
  return {
    // `null` when the window filed no image it reads, or is closed.
    read() {
      const span = window.take()
      const kept = span?.count ? keptRows(source, span, shape) : null
      if (!kept?.length) {
        worst.clear()
        return null
      }
      const summary = {
        frames: kept.length,
        steps: stepQuantiles(source.ring.rows!, kept, shape),
        worst: worst.read(names),
      }
      worst.clear()
      return summary
    },
    reset,
    close: () => window.close(),
  }
}

/**
 * The windows over the bound rows an engine files: each reads them from the rows it is opened over
 * (`StepRows`, the world's record of the frame's time, where each frame files its bound row: one
 * ring for every window), each with slowest images of its own, which `record` ranks.
 */
export function createStepWindows(
  row: Float64Array,
  options: { names: readonly string[]; worstCount: number },
) {
  const { names, worstCount } = options
  const shape: RowShape = { names, column: [], kept: [] }
  const tables: WorstTable[] = []
  return {
    /** Ranks the filled row under `frame` by `total` in each open window's slowest images: a
     *  window of the profile's rows only when the row is `profiled`. */
    record(frame: number, total: number, profiled: boolean) {
      for (const table of tables)
        if (profiled || !table.profiled) table.worst.file(row, frame, total)
    },
    /** Opens a window over `rows`: one per reader, opened once; `passive`, one that holds the rows
     *  open for no one, reading what others have them file. */
    openWindow: (rows: StepRows, passive = false) =>
      openStepWindow(tables, shape, worstCount, rows, passive),
  }
}
