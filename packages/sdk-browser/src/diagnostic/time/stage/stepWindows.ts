import { summaryOf } from '../../../../../math/src/scalar/quantile.ts'
import { createWorst } from './stageRings.ts'
import type { CpuStepSummary, CpuStepWindow } from './profiler.ts'
import {
  createRowRing,
  fileRow,
  openRowWindow,
  rowAt,
  type RowRing,
  type RowSpan,
} from '../../rowRing.ts'

type StepRows = RowRing<Float64Array>

/** The shape of the filed rows: the bound names and the scratch column. */
interface RowShape {
  names: readonly string[]
  column: Float64Array
}

/** Percentiles of each bound over the rows of `span` still in `source`. A bound an image did not
 *  file (`NaN`) is left out of its quantiles; a bound no image filed reads `NaN`, never zero. */
function stepQuantiles(source: StepRows, { first, count }: RowSpan, shape: RowShape) {
  const { names, column } = shape
  const rows = source.rows!
  const steps: CpuStepSummary['steps'] = {}
  for (let c = 0; c < names.length; c++) {
    let length = 0
    for (let i = 0; i < count; i++) {
      const ms = rows[rowAt(source, first + i) + c]
      if (Number.isFinite(ms)) column[length++] = ms
    }
    // One sort for the quantiles and the maximum (`summaryOf`).
    const summary = summaryOf(column.subarray(0, length))
    steps[names[c]] = summary
      ? { p50: summary.p50, p95: summary.p95, max: summary.max }
      : { p50: NaN, p95: NaN, max: NaN }
  }
  return steps
}

/** One open window's slowest images, ranked as rows are filed (`record`). */
type WorstTable = { worst: ReturnType<typeof createWorst>; reader: boolean }

/** What the windows share: the two rings — every row, filed while a reader's window is open, and
 *  the rows filed while profiled — and every open window's slowest images. */
interface WindowStore {
  profiledRows: StepRows
  allRows: StepRows
  worstTables: WorstTable[]
}

/** What drops `table` from `tables` once its window closes (`openRowWindow`'s `onClose`): made
 *  here, apart from the window, so it holds neither the window nor its holder. */
const dropTable = (tables: WorstTable[], table: WorstTable) => () =>
  void tables.splice(tables.indexOf(table), 1)

/** Opens a window over the images filed from now on, with slowest images of its own. */
function openStepWindow(
  store: WindowStore,
  shape: RowShape,
  worstCount: number,
  reader: boolean,
): CpuStepWindow {
  const { names } = shape
  const worst = createWorst(names.length, worstCount)
  const table = { worst, reader }
  store.worstTables.push(table)
  // A reader's window reads every filed row, any other the rows filed while profiled. A closed
  // window's slowest images are no longer kept, closed by its holder or once collected: nothing of
  // it runs per image.
  const source = reader ? store.allRows : store.profiledRows
  const window = openRowWindow(source, dropTable(store.worstTables, table))
  const reset = () => {
    window.take()
    worst.clear()
  }
  return {
    // `null` when the window filed no image it reads, or is closed.
    read() {
      const span = window.take()
      if (!span?.count) {
        worst.clear()
        return null
      }
      const steps = stepQuantiles(source, span, shape)
      const summary = { frames: span.count, steps, worst: worst.read(names) }
      worst.clear()
      return summary
    },
    reset,
    close: () => window.close(),
  }
}

/**
 * The windows over the rows an engine files: two rings of the filed rows (every row, what a
 * reader's window reads, and the rows filed while profiled, what the others read) and the windows
 * opened over them, each with slowest images of its own. A row filed for the readers alone never
 * enters the second ring, so it cannot push a profiled row out of a window that does not read it.
 */
export function createStepWindows(
  row: Float64Array,
  options: { names: readonly string[]; stepCapacity: number; worstCount: number },
) {
  const { names, stepCapacity, worstCount } = options
  const shape: RowShape = { names, column: new Float64Array(stepCapacity) }
  const ring = () => createRowRing((length) => new Float64Array(length), names.length, stepCapacity)
  // The ring of every row is made by the first reader and kept: with no reader open nothing is
  // copied into it.
  const store: WindowStore = { profiledRows: ring(), allRows: ring(), worstTables: [] }
  const file = (filing: StepRows) => {
    const at = fileRow(filing)
    filing.rows!.set(row, at)
  }
  return {
    /** Files the filled row, ranked under `frame` by `total` in each window's slowest images. With
     *  `readersOnly` only the reader windows' tables rank it and only reader windows read it. */
    record(frame: number, total: number, readersOnly: boolean) {
      if (store.allRows.starts.length > 0) file(store.allRows)
      if (!readersOnly) file(store.profiledRows)
      for (const table of store.worstTables)
        if (table.reader || !readersOnly) table.worst.file(row, frame, total)
    },
    /** The windows opened for a reader of their own and not closed. */
    readers: () => store.allRows.starts.length,
    /** Opens a window: one per reader, opened once. A `reader`'s window asks for the rows to be
     *  filed until it closes. */
    openWindow: (reader: boolean) => openStepWindow(store, shape, worstCount, reader),
  }
}
