// The reference matrix's report (#1598): every cell of the parity file, in its groups' order, from
// the digests both engines' runs left under one root (`digest.ts`): side by side at each key image of
// each view (ours on the left, the reference on the right), each measure judged, one line per cell
// and view; `matrix.json` and `matrix.md` under `--out`, the side-by-side pictures beside them.
// A cell or view a run did not reach is said, never left out.
//   node bench/dawn/parity/compare.ts --paths <parity-paths.json> --root <digest root> --out <folder>
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { decodePng, encodePng } from '../../../packages/sdk-node/src/image/png.mts'
import { frameTag, readMatrix, type MatrixCell } from './cells.ts'
import type { CellMetrics } from './metrics.ts'
import { sideBySide } from './regions.ts'
import { judgeTiming, judgeView, reportMarkdown, smear, type CellReport } from './report.ts'
import { levelOfFile, type CellTiming } from './timing.ts'
import { judgeLower, TOLERANCES } from './verdict.ts'

type Engine = 'ours' | 'reference'
type DigestCell = {
  metrics: CellMetrics
  pictures: Record<string, Record<string, string>>
  /** What our run of the view drew at (`CellTiming.resolved`); absent from the reference's. */
  resolved?: CellTiming['resolved']
}
type Digest = { folder: string; cells: Record<string, DigestCell> }

const USAGE =
  'usage: node bench/dawn/parity/compare.ts --paths <parity-paths.json> --root <digest root> --out <folder>'

const digestsRead = new Map<string, Digest | null>()

/** The digest one engine's run left for `group` in `view`, `null` where none ran; each read once. */
function readDigest(root: string, engine: Engine, view: string, group: string): Digest | null {
  const folder = join(root, engine, view, group)
  if (!digestsRead.has(folder)) {
    const file = join(folder, 'digest.json')
    digestsRead.set(
      folder,
      existsSync(file) ? { folder, cells: JSON.parse(readFileSync(file, 'utf8')).cells } : null,
    )
  }
  return digestsRead.get(folder)!
}

/** The timing runs' cells of one engine for `group`, by quality level (`timingFile`): ours one, the
 *  reference one a level it was timed at; empty where none ran. */
function readTiming(root: string, engine: Engine, group: string) {
  const folder = join(root, engine, 'timing')
  const levels: Record<string, Record<string, CellTiming>> = {}
  for (const file of existsSync(folder) ? readdirSync(folder) : []) {
    const level = levelOfFile(group, file)
    if (level !== null) levels[level] = JSON.parse(readFileSync(join(folder, file), 'utf8')).cells
  }
  return levels
}

/** One cell's timings at each level that holds it. */
const cellLevels = (levels: Record<string, Record<string, CellTiming>>, name: string) =>
  Object.fromEntries(
    Object.entries(levels).flatMap(([level, cells]) => (cells[name] ? [[level, cells[name]]] : [])),
  )

const picture = (digest: Digest, file: string) => decodePng(readFileSync(join(digest.folder, file)))

/** Ours and the reference side by side at each key image both kept, written under `out`. */
function sideBySides(cell: MatrixCell, view: string, ours: Digest, reference: Digest, out: string) {
  const written: string[] = []
  for (const frame of cell.keyShots) {
    const [o, r] = [
      ours.cells[cell.name]?.pictures[frame],
      reference.cells[cell.name]?.pictures[frame],
    ]
    for (const kind of ['crop', 'preview'] as const) {
      if (!o?.[kind] || !r?.[kind]) continue
      const name = `${cell.name}-${view}-${frameTag(frame)}-${kind}.png`
      const both = sideBySide(picture(ours, o[kind]), picture(reference, r[kind]))
      writeFileSync(join(out, 'pictures', name), encodePng(both.width, both.height, both.rgba))
      written.push(`pictures/${name}`)
    }
  }
  return written
}

/** One engine's history smear on `cell` from its final and no-temporal-AA thumbnails. */
function engineSmear(cell: MatrixCell, final: Digest | null, noTaa: Digest | null) {
  const [f, n] = [final?.cells[cell.name]?.pictures ?? {}, noTaa?.cells[cell.name]?.pictures ?? {}]
  const pairs = Object.keys(f)
    .filter((frame) => f[frame].thumb && n[frame]?.thumb)
    .map((frame) => ({
      frame: Number(frame),
      final: picture(final!, f[frame].thumb),
      noTaa: picture(noTaa!, n[frame].thumb),
    }))
  return smear(cell, pairs)
}

function main() {
  const { values } = parseArgs({
    options: { paths: { type: 'string' }, root: { type: 'string' }, out: { type: 'string' } },
  })
  const { paths, root, out } = values
  if (!paths || !root || !out) throw new Error(`BENCH_PARITY: ${USAGE}`)
  const matrix = readMatrix(paths)
  mkdirSync(join(out, 'pictures'), { recursive: true })
  const cells: CellReport[] = []
  for (const [group, names] of Object.entries(matrix.groups)) {
    const timing = {
      ours: readTiming(root, 'ours', group),
      reference: readTiming(root, 'reference', group),
    }
    const digests = (view: string) => ({
      ours: readDigest(root, 'ours', view, group),
      reference: readDigest(root, 'reference', view, group),
    })
    for (const name of names) {
      const cell = matrix.cells[name]
      const views: CellReport['views'] = {}
      for (const view of cell.views) {
        const { ours, reference } = digests(view)
        const [o, r] = [ours?.cells[name], reference?.cells[name]]
        views[view] = {
          judged: o && r ? judgeView(o.metrics, r.metrics) : null,
          pictures:
            ours && reference && o && r ? sideBySides(cell, view, ours, reference, out) : [],
          ran: { ours: !!o, reference: !!r },
          oursResolved: o?.resolved ?? null,
        }
      }
      const [final, noTaa] = [digests('final'), digests('notaa')]
      cells.push({
        name,
        tier: cell.matrix.tier,
        group,
        motion: cell.matrix.motion,
        description: cell.description,
        timing: judgeTiming(
          Object.values(cellLevels(timing.ours, name))[0] ?? null,
          cellLevels(timing.reference, name),
        ),
        smear: judgeLower(
          engineSmear(cell, final.ours, noTaa.ours),
          engineSmear(cell, final.reference, noTaa.reference),
          TOLERANCES.levels,
        ),
        views,
      })
    }
  }
  writeFileSync(join(out, 'matrix.json'), JSON.stringify({ paths, root, cells }, null, 1))
  writeFileSync(join(out, 'matrix.md'), reportMarkdown(cells))
  console.log(`report: ${join(out, 'matrix.md')} (${cells.length} cells)`)
}

if (import.meta.main) main()
