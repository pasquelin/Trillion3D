// The frame time of each cell of the reference matrix (#1598) and its cost by family of passes, the
// same families for both engines: our bench's report (a timing run, no capture: each measured segment
// a cell, its GPU time per image and its passes' medians, filed by the stage each pass declares), and
// the reference's per-cell file (`cells.json`, written by the reference project's profile parser from
// its CSV, its own columns filed in the same families there).
import { readFileSync } from 'node:fs'

/** The families a frame's cost is set side by side in. */
export const FAMILIES = [
  'geometry',
  'shadows',
  'lighting',
  'indirect',
  'reflections',
  'translucency',
  'sky',
  'taa',
  'post',
  'other',
] as const
type Family = (typeof FAMILIES)[number]

/** Our stages (`WEBGPU_STAGE_GROUPS`, `packages/sdk-browser/src/diagnostic/time/stage/passDeclaration.ts`)
 *  by family; a stage not named here is `other`: the scene's update, streaming, commands, what stands
 *  apart from the image. */
const STAGE_FAMILY: Partial<Record<string, Family>> = {
  selection: 'geometry',
  cutAdoption: 'geometry',
  hiZ: 'geometry',
  geometry: 'geometry',
  coplanar: 'geometry',
  shadows: 'shadows',
  lights: 'lighting',
  lightLists: 'lighting',
  lighting: 'lighting',
  surfaceAtlas: 'indirect',
  bounce: 'indirect',
  reflections: 'reflections',
  transparents: 'translucency',
  antialiasing: 'taa',
  effects: 'post',
  present: 'post',
}

/** A pass of the sky, the air, the clouds or the fog, by its label, whatever its stage. */
const SKY = /sky|cloud|fog|atmospher/i

/** The family of one of our passes, by its label and stage. */
export const familyOf = (pass: { name: string; stage: string }): Family =>
  SKY.test(pass.name) ? 'sky' : (STAGE_FAMILY[pass.stage] ?? 'other')

/** A cell's frame time (ms an image) and its cost by family (ms an image). */
export type CellTiming = {
  gpuMs: { mean: number; median: number; p95: number } | null
  families: Partial<Record<Family, number>>
  images: number | null
  /** What the run drew at: ours as the page resolved it (`resolvedRun`, `../runs/benchQuality.ts`),
   *  `null` where the report holds none (the reference's level is its file's, `timingLevel`). */
  resolved?: {
    preset: unknown
    renderScale: unknown
    canvas: string | null
    drawn: Record<string, number>
  } | null
}

/** Our passes' medians (`passTimes`, `../report/summary.ts`) added by family. */
export function familyCosts(passes: readonly { name: string; stage: string; median: number }[]) {
  const costs: Partial<Record<Family, number>> = {}
  for (const pass of passes) costs[familyOf(pass)] = (costs[familyOf(pass)] ?? 0) + pass.median
  return costs
}

/** Each measured segment of our bench's report as a cell's timing. */
export function oursTiming(report: string): Record<string, CellTiming> {
  const json = JSON.parse(readFileSync(report, 'utf8'))
  const cells: Record<string, CellTiming> = {}
  for (const segment of json.segments) {
    if (!segment.measured) continue
    const frame = segment.frame as { mean: number; median: number; p95: number; n: number } | null
    cells[segment.name] = {
      gpuMs: frame ? { mean: frame.mean, median: frame.median, p95: frame.p95 } : null,
      families: familyCosts(segment.passes?.passes ?? []),
      images: frame?.n ?? null,
      resolved: segment.resolved ?? null,
    }
  }
  return cells
}

/** The reference's per-cell file as cells' timings; a cell its parser could not read is left out. */
export function referenceTiming(file: string): Record<string, CellTiming> {
  const json = JSON.parse(readFileSync(file, 'utf8'))
  const cells: Record<string, CellTiming> = {}
  type Row = {
    gpuMs?: { mean: number; p50: number; p95: number }
    families: Partial<Record<Family, number>>
    images: number
  }
  for (const [name, cell] of Object.entries<Row>(json.cells)) {
    if (!cell.gpuMs) continue
    cells[name] = {
      gpuMs: { mean: cell.gpuMs.mean, median: cell.gpuMs.p50, p95: cell.gpuMs.p95 },
      families: cell.families,
      images: cell.images,
    }
  }
  return cells
}

/** The quality level a reference run was timed at, as its per-cell file names it (`scalability`: 3
 *  Epic, 4 Cinematic): `sg<n>`, empty where the run named none. */
export const timingLevel = (scalability: unknown) =>
  Number.isInteger(scalability) ? `sg${scalability}` : ''

/** The file a timing run of `group` at `level` is kept in: one a level, so a group timed at Epic and
 *  at Cinematic keeps both. */
export const timingFile = (group: string, level: string) =>
  `${group}${level ? `-${level}` : ''}.json`

/** The level of a timing file of `group` (`timingFile`), `null` for a file of another group. */
export function levelOfFile(group: string, file: string): string | null {
  const match = new RegExp(`^${group.replace(/\W/g, '\\$&')}(?:-(sg\\d+))?\\.json$`).exec(file)
  return match ? (match[1] ?? '') : null
}
