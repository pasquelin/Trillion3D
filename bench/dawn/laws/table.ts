// A law's table again from its points' merged reports, in the law's point order: what `sweep.ts`
// prints, for reports measured before a column was added or read again later.
//   node bench/dawn/laws/table.ts <law> <report.json>…
import type { BenchReport } from '../report/merge.ts'
import { graphOf } from './graphWeight.ts'
import { lawTable, pointRow } from './lawTable.ts'
import { cookedAt, lawOf } from './points.ts'
import { readJson } from '../../../scripts/git/repository-files.ts'

const [name, ...reports] = process.argv.slice(2)
const law = lawOf(name ?? '')
if (reports.length > law.points.length)
  throw new Error(`LAW_TABLE: ${reports.length} reports for ${law.points.length} points`)
const rows = reports.map((path, k) =>
  pointRow(law.points[k].x, readJson(path) as BenchReport, graphOf(cookedAt(law.points[k]))),
)
console.log(lawTable(law, rows))
