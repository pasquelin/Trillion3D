// What the reference matrix (#1598) reads beside the images: the cells of the parity file (`PARITY_PATHS`,
// written by the reference project's path maker — the same rows both engines play), and the captures
// one run took, from either engine: our bench's report (each segment a cell, each capture under its
// image's number) or the reference's run folder (`layout.json`, `shots/<cell>_fNNNNN.png`).
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Share } from './regions.ts'

/** A window of a cell's images, first and last included. */
export type Window = readonly [number, number]

/** A box of a moving object at an image, as shares of it, and its name. */
type ObjectBox = readonly [number, number, number, number, string]

/** A cell of the matrix as the report reads it. */
export type MatrixCell = {
  name: string
  frames: number
  shots: readonly number[]
  viewShots: readonly number[]
  keyShots: readonly number[]
  windows: { still?: readonly Window[]; moving?: readonly Window[]; recover?: readonly Window[] }
  roi: Share
  /** The moving objects' boxes at each image captured in any view, by its number. */
  objects: Record<string, readonly ObjectBox[]>
  focus: readonly string[] | null
  /** Whether the trail the focus leaves is read: the camera stands while it moves. */
  trail: boolean
  /** The focus objects' box at every image of the cell, `null` where none is seen. */
  focusBoxes: readonly (Share | null)[] | null
  matrix: { place: string | null; motion: string; tier: number; group: string; cut: number | null }
  views: readonly string[]
  description: string
}

/** The parity file's matrix: its cells, its run groups in order, its views. */
type Matrix = {
  cells: Record<string, MatrixCell>
  groups: Record<string, readonly string[]>
  views: Record<string, { shots: string; ours: string | null }>
}

function fail(message: string): never {
  throw new Error(`BENCH_PARITY: ${message}`)
}

/** The matrix of the parity file at `file`: refused by name where it holds none. */
export function readMatrix(file: string): Matrix {
  if (!existsSync(file)) fail(`no parity file ${file}`)
  const json = JSON.parse(readFileSync(file, 'utf8'))
  if (json.matrixSchema !== 'parity-matrix/1')
    fail(`${file} holds no matrix (matrixSchema ${json.matrixSchema})`)
  const cells: Record<string, MatrixCell> = {}
  for (const [name, path] of Object.entries<Record<string, unknown>>(json.paths))
    if (path.matrix) cells[name] = { name, ...(path as Omit<MatrixCell, 'name'>) }
  return { cells, groups: json.groups, views: json.views }
}

/** The captures of one run: by cell, each image's number to its PNG. */
export type RunShots = Map<string, Map<number, string>>

/** A frame's number as the file names carry it. */
export const frameTag = (frame: number) => `f${String(frame).padStart(5, '0')}`

/** The captures of a reference run folder, from its layout: every capture it asked, found or not. */
export function referenceShots(folder: string): { view: string; group: string; shots: RunShots } {
  const layout = JSON.parse(readFileSync(join(folder, 'layout.json'), 'utf8'))
  const shots: RunShots = new Map()
  for (const cell of layout.cells as { name: string; shots: number[] }[])
    shots.set(
      cell.name,
      new Map(cell.shots.map((k) => [k, join(folder, 'shots', `${cell.name}_${frameTag(k)}.png`)])),
    )
  return { view: layout.view, group: layout.map, shots }
}

/** The captures of our bench's report (`.mesure/out/bench-gpu/<stem>.json`): each measured segment
 *  a cell, its first play's captures under their images' numbers; the warm-ups hold none. */
export function oursShots(report: string): RunShots {
  const json = JSON.parse(readFileSync(report, 'utf8'))
  const shots: RunShots = new Map()
  for (const segment of json.segments as {
    name: string
    measured: boolean
    captures: { frame?: number; path: string }[][]
  }[]) {
    if (!segment.measured) continue
    const taken = (segment.captures[0] ?? []).filter((c) => c.frame !== undefined)
    shots.set(segment.name, new Map(taken.map((c) => [c.frame!, c.path])))
  }
  return shots
}
