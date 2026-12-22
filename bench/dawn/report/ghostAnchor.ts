// A ghost path's anchor (#1598): beside its thresholds, the look of a few instants of its references
// — a coarse grid of their colour (`../ghost/anchorGrid.ts`) — and what the engine drew there (their
// census, `../ghost/census.ts`). Every ghost run holds the images it judges by to it before judging:
// the references it reads or draws, or an A/A's first play. An engine that stopped drawing half the
// scene draws references and live plays that agree with each other; they no longer agree with the
// anchor. A change of look is anchored again by `--ghost-anchor write` alone, never by a run.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { keptFile } from '../runs/ghostFiles.ts'
import { appendAll } from '../../../packages/math/src/sequence/lists.ts'
import { decodePng, encodePng } from '../../../packages/sdk-node/src/image/png.mts'
import {
  ANCHOR_GRID,
  CELL_LEVELS,
  coarseGrid,
  holdCells,
  sideBySide,
  type Rgba,
} from '../ghost/anchorGrid.ts'
import { censusMoves, refuseNewRefusals, type Census } from '../ghost/census.ts'
import { voidOf } from './voidPairs.ts'

const ANCHOR_FORMAT = 'trillion3d-ghost-anchor/1'

/** Where a path's anchor is kept: beside its thresholds (`keptFile`). */
export const anchorFile = (page: string, path: string) => keptFile('anchor', page, path)

/** One instant of an anchor: its capture's name, its cells (`coarseGrid`, base64) and census. */
type AnchorInstant = { shot: string; cells: string; census?: Census; refusals?: string[] }
export type Anchor = {
  format: string
  page: string
  path: string
  commit: string
  grid: [number, number]
  instants: AnchorInstant[]
}

/** An image an anchor reads: its capture's name, its file and what the engine drew there. */
export type Seen = {
  shot: string
  image: string
  census?: Census
  refusals?: string[]
  /** Why it may miss an object (`voidOf`): it is held to nothing, and makes no anchor. */
  incomplete?: string
}

const decodeFile = (image: string): Rgba => decodePng(readFileSync(image))

/** References' records as an anchor reads them. */
export const seenOf = (records: Iterable<Seen>): Seen[] =>
  [...records].map(({ shot, image, census, refusals, incomplete }) => ({
    shot,
    image,
    ...(census && { census }),
    ...(refusals && { refusals }),
    ...(incomplete && { incomplete }),
  }))

/** Why `seen` makes no anchor: an image of it is void — what it may miss is no look to hold to —, or
 *  it holds none; `null` where every one is whole. */
function noAnchorOf(seen: readonly Seen[]) {
  if (!seen.length) return 'no reference to make it from'
  const voids = seen.flatMap((one) => (one.incomplete ? [`${one.shot}: ${voidOf(one)}`] : []))
  return voids.length
    ? `${voids.length} of ${seen.length} references void: ${voids.slice(0, 4).join('; ')}`
    : null
}

/** Every refusal `seen` holds, each once. */
const refusalsIn = (seen: readonly { refusals?: string[] }[]) => [
  ...new Set(seen.flatMap(({ refusals = [] }) => refusals)),
]

/** The instants an anchor keeps of a path's captures, in their order: the first, the middle and
 *  the last. */
export function anchorInstants(shots: readonly string[]) {
  if (!shots.length) return []
  return [...new Set([shots[0], shots[Math.floor((shots.length - 1) / 2)], shots.at(-1)!])]
}

/** The anchor of `seen`, the references of `commit`: its instants' cells and census. */
export function makeAnchor(
  { page, path, commit }: { page: string; path: string; commit: string },
  seen: readonly Seen[],
  decode = decodeFile,
): Anchor {
  const instants = anchorInstants(seen.map(({ shot }) => shot)).map((shot) => {
    const { image, census, refusals } = seen.find((one) => one.shot === shot)!
    const cells = Buffer.from(coarseGrid(decode(image))).toString('base64')
    return { shot, cells, ...(census && { census }), ...(refusals?.length ? { refusals } : {}) }
  })
  return { format: ANCHOR_FORMAT, page, path, commit, grid: [...ANCHOR_GRID], instants }
}

/** The anchor kept in `file`, `null` where none is. */
export function readAnchor(file: string): Anchor | null {
  if (!existsSync(file)) return null
  const anchor = JSON.parse(readFileSync(file, 'utf8')) as Anchor
  if (anchor.format !== ANCHOR_FORMAT)
    throw new Error(`BENCH_GHOST_ANCHOR: ${file} is no ${ANCHOR_FORMAT}`)
  return anchor
}

export const writeAnchor = (file: string, anchor: Anchor) =>
  writeFileSync(file, `${JSON.stringify(anchor, null, 1)}\n`)

/**
 * How `seen` holds to `anchor`, each instant the anchor keeps that `seen` has whole: a finding where more
 * than its share of cells moved or its mean shifted (`holdCells`), or a census word moved — `live`
 * images, drawn at their own scale, by the words no scale moves —, its picture (the anchor's cells,
 * these and their difference) written into `pictures`.
 * Returns the instants compared and the findings.
 */
export function holdToAnchor(
  anchor: Anchor,
  seen: readonly Seen[],
  {
    live = false,
    pictures,
    decode = decodeFile,
  }: { live?: boolean; pictures?: string; decode?: (image: string) => Rgba } = {},
) {
  const findings: string[] = []
  let compared = 0
  for (const instant of anchor.instants) {
    const now = seen.find(({ shot }) => shot === instant.shot)
    if (!now || now.incomplete) continue
    compared++
    const kept = new Uint8Array(Buffer.from(instant.cells, 'base64'))
    const cells = coarseGrid(decode(now.image), anchor.grid)
    const held = holdCells(kept, cells, anchor.grid)
    // A live image is drawn at its own scale: its census is held by the words no scale moves.
    const moved = instant.census && now.census ? censusMoves(instant.census, now.census, live) : []
    if (held.holds && !moved.length) continue
    let picture = ''
    // No folder named, no picture: a write's diff or a test.
    if (pictures) {
      mkdirSync(pictures, { recursive: true })
      picture = join(pictures, `anchor-${instant.shot}.png`)
      const { width, height, rgba } = sideBySide(kept, cells, anchor.grid)
      writeFileSync(picture, encodePng(width, height, rgba))
    }
    const { x, y, levels } = held.worst
    findings.push(
      `${instant.shot}: ${(100 * held.share).toFixed(1)} % of the cells moved past ${CELL_LEVELS} levels, the worst (${x}, ${y}) by ${levels}; the mean ${held.shift >= 0 ? '+' : ''}${(100 * held.shift).toFixed(1)} %` +
        (moved.length ? `; the census moved: ${moved.join(', ')}` : '') +
        (picture ? ` (${picture}: the anchor, now, their difference ×4)` : ''),
    )
  }
  return { compared, findings }
}

/** The verdict line of `held` against `file`, or the refusal by name where it found a look that is
 *  not the anchor's (`BENCH_GHOST_ANCHOR`). `what` names the images held. */
function anchorVerdict(file: string, what: string, held: ReturnType<typeof holdToAnchor>) {
  if (held.findings.length)
    throw new Error(
      `BENCH_GHOST_ANCHOR: ${what} do not look like the anchor ${file} at ${held.findings.length} of ${held.compared} instants:\n${held.findings.join('\n')}`,
    )
  return held.compared
    ? `anchor: ${what} hold to ${file} at ${held.compared} instants`
    : `anchor: ${what} have none of the instants ${file} keeps: held to nothing`
}

/** What a ghost run is held to its anchor as: its file, its page and path, the commit its images are
 *  of, whether they are an A/A's live images (held by the census words no scale moves: a live play
 *  draws at its own scale), and whether this run sets the path's thresholds (an anchor absent is
 *  then written with them). */
export type AnchorRun = {
  file: string
  page: string
  path: string
  commit: string
  live: boolean
  setsThresholds: boolean
}

/** Holds a ghost run's images to its path's anchor before any is judged (`anchorVerdict`): the line
 *  the report's title says. First, a world that could not draw what the anchor's drew — anything,
 *  where the path has no anchor — ends the run by name (`BENCH_WORLD_REFUSED`). A path with none
 *  says so; the run that sets its thresholds writes it from the same references, unless one is void:
 *  none is written then, and the line says why. */
export function holdRunToAnchor(
  run: AnchorRun,
  seen: readonly Seen[],
  pictures: string,
  decode = decodeFile,
) {
  const anchor = readAnchor(run.file)
  const what = run.live ? "the first play's images" : 'the references'
  refuseNewRefusals(what, anchor ? refusalsIn(anchor.instants) : null, refusalsIn(seen))
  if (!anchor) {
    if (!run.setsThresholds || run.live)
      return `anchor: none for ${run.page}-${run.path}: its images are held to nothing`
    const why = noAnchorOf(seen)
    if (why) return `anchor: not written, ${why}`
    writeAnchor(run.file, makeAnchor(run, seen, decode))
    return `anchor: written with the thresholds, from these references: ${run.file}`
  }
  const held = holdToAnchor(anchor, seen, { live: run.live, pictures, decode })
  return anchorVerdict(run.file, what, held)
}

/** `--ghost-anchor write`: the anchor made again from `seen`, the references of `run.commit`, and
 *  what moved from the one before, instant by instant, its pictures in `pictures` — the diff a
 *  reviewer reads before the file is committed. The lines said. Refused by name where a reference is
 *  void, the anchor there kept. */
export function rewriteAnchor(
  run: AnchorRun,
  seen: readonly Seen[],
  pictures: string,
  decode = decodeFile,
) {
  const why = noAnchorOf(seen)
  if (why) throw new Error(`BENCH_GHOST_ANCHOR: ${run.file} not written: ${why}`)
  const before = readAnchor(run.file)
  const anchor = makeAnchor(run, seen, decode)
  const lines = [`anchor: ${run.file} written from the references of ${run.commit.slice(0, 10)}`]
  if (before) {
    const held = holdToAnchor(before, seen, { pictures, decode })
    appendAll(lines, [
      `anchor: against the one of ${before.commit.slice(0, 10)}, ${held.findings.length} of ${held.compared} instants moved`,
      ...held.findings.map((finding) => `anchor: moved ${finding}`),
    ])
  } else lines.push('anchor: the path had none')
  for (const { shot, census } of anchor.instants)
    lines.push(
      `anchor: ${shot} census ${census ? JSON.stringify(census) : 'none (references older than the census)'}`,
    )
  // An anchor written while the world refuses something says so: what it lets the runs refuse.
  const refused = refusalsIn(anchor.instants)
  lines.push(
    refused.length
      ? `anchor: WRITTEN WHILE THE WORLD COULD NOT DRAW ${refused.length === 1 ? 'ONE THING' : `${refused.length} THINGS`}, which the runs held to it may refuse too: ${refused.join('; ')}`
      : 'anchor: the world refused nothing',
  )
  writeAnchor(run.file, anchor)
  return lines
}
