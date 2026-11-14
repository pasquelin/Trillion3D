// The digest of one run of the reference matrix (#1598), from either engine, in one view: each cell's
// measures (`metrics.ts`) read from its full-size captures, and the few small pictures the report
// shows — at each key image a crop at full size round the cell's region (or its moving subject) and
// the whole image an eighth of its size, and in the final view and the one without temporal
// antialiasing every view image a sixteenth of its size (the report holds one against the other).
// `--delete` removes the full captures once the digest is written: a run's PNGs are some 11 MB each.
// `--view timing` reads a timing run instead (no capture): each cell's frame time and family costs.
//   node bench/dawn/parity/digest.ts --paths <parity-paths.json> --engine ours|reference
//     --view <final|notaa|lighting|indirect|reflections|shadows|timing>
//     --run <our bench report .json | the reference's run folder> --out <root> [--delete]
// Writes <root>/<engine>/<view>/<group>/digest.json and its pictures, or <root>/<engine>/timing/<group>.json.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { appendAll } from '../../../packages/math/src/sequence/lists.ts'
import { decodePng, encodePng } from '../../../packages/sdk-node/src/image/png.mts'
import type { Picture } from '../ghost/judge.ts'
import {
  frameTag,
  oursShots,
  readMatrix,
  referenceShots,
  type MatrixCell,
  type RunShots,
} from './cells.ts'
import { cellMetrics } from './metrics.ts'
import { around, cut, shrink, type Share } from './regions.ts'
import { oursTiming, referenceTiming, timingFile, timingLevel, type CellTiming } from './timing.ts'

/** How many times smaller the preview and the thumbnail are than a capture, each way. */
const PREVIEW_FACTOR = 8
const THUMB_FACTOR = 16
/** The crop's size, pixels at full size. */
const CROP = [512, 384] as const
/** The views whose thumbnails are kept: the final image and the one without temporal antialiasing. */
const THUMBED = new Set(['final', 'notaa'])
/** The least share of the image a focus box covers to be the crop's centre rather than the cell's region. */
const FOCUS_LEAST = 0.002

const USAGE =
  'usage: node bench/dawn/parity/digest.ts --paths <parity-paths.json> --engine ours|reference --view <view|timing> --run <report.json | run folder> --out <root> [--delete]'

function fail(message: string): never {
  throw new Error(`BENCH_PARITY: ${message}`)
}

/** The run group our bench's report played (`--scenario parity:@<group>`), else its scenario. */
function oursGroup(report: string) {
  const scenario: string = JSON.parse(readFileSync(report, 'utf8')).bench.scenario
  return scenario.replace(/^parity:@?/, '').replace(/\W+/g, '-')
}

/** Refuses our report drawn in another view than `ours` (the bench's `--view`; `null` the page's image). */
function checkOursView(report: string, ours: string | null) {
  const inputs: string[] = JSON.parse(readFileSync(report, 'utf8')).inputs ?? []
  const drawn = inputs.find((line) => line.startsWith('drawn in the view '))
  const seen = drawn ? drawn.slice('drawn in the view '.length).split(' ')[0] : null
  if (seen !== ours)
    fail(`${report} was drawn in the view ${seen ?? '(none)'}, not ${ours ?? '(none)'}`)
}

/** Where a key image's crop is centred: the focus box there where it covers enough, else the cell's region. */
function cropCentre(cell: MatrixCell, frame: number): Share {
  const box = cell.focusBoxes?.[frame]
  return box && (box[2] - box[0]) * (box[3] - box[1]) >= FOCUS_LEAST ? box : cell.roi
}

const writePng = (file: string, { width, height, rgba }: Picture) =>
  writeFileSync(file, encodePng(width, height, rgba))

/** The small pictures of `cell` at `frame`, written under `folder`: their file names by kind. */
function pictures(folder: string, cell: MatrixCell, frame: number, view: string, picture: Picture) {
  const stem = `${cell.name}-${frameTag(frame)}`
  const written: Record<string, string> = {}
  if (THUMBED.has(view) && cell.viewShots.includes(frame)) {
    written.thumb = `${stem}-thumb.png`
    writePng(join(folder, written.thumb), shrink(picture, THUMB_FACTOR))
  }
  if (cell.keyShots.includes(frame)) {
    written.preview = `${stem}-preview.png`
    writePng(join(folder, written.preview), shrink(picture, PREVIEW_FACTOR))
    written.crop = `${stem}-crop.png`
    writePng(
      join(folder, written.crop),
      cut(picture, around(cropCentre(cell, frame), CROP[0], CROP[1], picture)),
    )
  }
  return written
}

function main() {
  const { values } = parseArgs({
    options: {
      paths: { type: 'string' },
      engine: { type: 'string' },
      view: { type: 'string' },
      run: { type: 'string' },
      out: { type: 'string' },
      delete: { type: 'boolean', default: false },
    },
  })
  const { paths, engine, view, run, out } = values
  if (!paths || !run || !out || !view || (engine !== 'ours' && engine !== 'reference')) fail(USAGE)
  const matrix = readMatrix(paths)
  if (view === 'timing') {
    const file = engine === 'reference' && !run.endsWith('.json') ? join(run, 'cells.json') : run
    const json = engine === 'reference' ? JSON.parse(readFileSync(file, 'utf8')) : null
    const group = engine === 'ours' ? oursGroup(file) : (json.map as string)
    // The reference is timed at each quality level (Epic and Cinematic), one file a level.
    const level = engine === 'ours' ? '' : timingLevel(json.scalability)
    const cells = engine === 'ours' ? oursTiming(file) : referenceTiming(file)
    const target = join(out, engine, 'timing', timingFile(group, level))
    mkdirSync(join(out, engine, 'timing'), { recursive: true })
    writeFileSync(target, JSON.stringify({ engine, group, level, run, cells }, null, 1))
    console.log(`timing of ${Object.keys(cells).length} cells: ${target}`)
    return
  }
  if (!matrix.views[view])
    fail(`--view ${view}; one of ${Object.keys(matrix.views).join(', ')}, timing`)
  let group: string, shots: RunShots
  if (engine === 'ours') {
    checkOursView(run, matrix.views[view].ours)
    ;[group, shots] = [oursGroup(run), oursShots(run)]
  } else {
    const shot = referenceShots(run)
    if (shot.view !== view) fail(`${run} was shot in the view ${shot.view}, not ${view}`)
    ;[group, shots] = [shot.group, shot.shots]
  }
  const folder = join(out, engine, view, group)
  mkdirSync(folder, { recursive: true })
  const digest: Record<string, unknown> = {}
  const read: string[] = []
  // What each of our cells ran at as the page resolved it: a capture run's own, its scale may
  // differ from its timing run's.
  const ran: Record<string, CellTiming> = engine === 'ours' ? oursTiming(run) : {}
  for (const [name, taken] of shots) {
    const cell = matrix.cells[name]
    if (!cell) fail(`${name} is no cell of the matrix in ${paths}`)
    const frames = [...taken.keys()].filter((f) => existsSync(taken.get(f)!)).sort((a, b) => a - b)
    const missing = [...taken.keys()].filter((f) => !existsSync(taken.get(f)!))
    const load = (frame: number) => decodePng(readFileSync(taken.get(frame)!))
    const metrics = cellMetrics(cell, frames, load)
    const kept: Record<number, Record<string, string>> = {}
    for (const frame of frames)
      if (cell.keyShots.includes(frame) || (THUMBED.has(view) && cell.viewShots.includes(frame)))
        kept[frame] = pictures(folder, cell, frame, view, load(frame))
    const resolved = ran[name]?.resolved ?? null
    digest[name] = { metrics, frames, missing, pictures: kept, resolved }
    appendAll(
      read,
      frames.map((f) => taken.get(f)!),
    )
    console.log(
      `${name}: ${frames.length} captures read${missing.length ? `, ${missing.length} MISSING` : ''}`,
    )
  }
  writeFileSync(
    join(folder, 'digest.json'),
    JSON.stringify({ engine, view, group, run, cells: digest }, null, 1),
  )
  if (values.delete) for (const file of read) rmSync(file, { force: true })
  console.log(
    `digest: ${join(folder, 'digest.json')}${values.delete ? ` (${read.length} captures deleted)` : ''}`,
  )
}

if (import.meta.main) main()
