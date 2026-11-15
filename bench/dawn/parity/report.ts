// The reference matrix's report (#1598), from the two engines' digests: per cell its frame time and
// family costs side by side, per view each measure judged (`verdict.ts`), the history smear of each
// engine (its final image against its own image without temporal antialiasing), and one verdict line
// per cell and view; as JSON and as a Markdown table a page is made from.
import type { Picture } from '../ghost/judge.ts'
import type { MatrixCell } from './cells.ts'
import type { CellMetrics } from './metrics.ts'
import { change, meanChange, regionMask, toPixels } from './regions.ts'
import { FAMILIES, type CellTiming } from './timing.ts'
import { judgeLower, TOLERANCES, verdictText, type Judged } from './verdict.ts'

/** Each measure of one view judged, ours against the reference. */
type ViewJudged = {
  stillNoise: Judged
  stillNoise16: Judged
  trail: Judged
  settle: Judged
  /** The mean move from an image to the next while the camera moves: read side by side, not judged. */
  moving: { ours: number | null; reference: number | null }
  /** The tile each engine moves most in, held still, and its share over 8 levels. */
  worstTile: { ours: [string, number] | null; reference: [string, number] | null }
}

const worstTile = (metrics: CellMetrics): [string, number] | null => {
  const tiles = Object.entries(metrics.still?.tiles ?? {}).filter(([name]) => name !== 'all')
  if (!tiles.length) return null
  const [name, worst] = tiles.reduce((a, b) => (b[1].over8 > a[1].over8 ? b : a))
  return [name, worst.over8]
}

/** One view of one cell judged. */
export function judgeView(ours: CellMetrics, reference: CellMetrics): ViewJudged {
  return {
    stillNoise: judgeLower(
      ours.still?.tiles.all.over8,
      reference.still?.tiles.all.over8,
      TOLERANCES.share,
    ),
    stillNoise16: judgeLower(
      ours.still?.tiles.all.over16,
      reference.still?.tiles.all.over16,
      TOLERANCES.share,
    ),
    trail: judgeLower(ours.trail?.all.mean, reference.trail?.all.mean, TOLERANCES.levels),
    settle: judgeLower(
      ours.recover?.settleFrames,
      reference.recover?.settleFrames,
      TOLERANCES.frames,
    ),
    moving: { ours: ours.moving?.all.mean ?? null, reference: reference.moving?.all.mean ?? null },
    worstTile: { ours: worstTile(ours), reference: worstTile(reference) },
  }
}

/** One engine's history smear on `cell`: the mean move between its final image and its image without
 *  temporal antialiasing at the same images (`pairs`, thumbnails of both), over the focus box where
 *  the cell has one there, else over the whole image; `null` where no image pairs. */
export function smear(
  cell: MatrixCell,
  pairs: readonly { frame: number; final: Picture; noTaa: Picture }[],
) {
  if (!pairs.length) return null
  return meanChange(
    pairs.map(({ frame, final, noTaa }) => {
      const box = cell.focusBoxes?.[frame]
      const inside = box ? toPixels(box, final.width, final.height) : null
      return change(final, noTaa, regionMask(final.width, final.height, inside))
    }),
  ).mean
}

/** A cell of the report. */
export type CellReport = {
  name: string
  tier: number
  group: string
  motion: string
  description: string
  timing: {
    ours: CellTiming | null
    /** The reference's fastest quality level on this cell, the one ours is judged against. */
    reference: CellTiming | null
    /** Its level (`sg3` Epic, `sg4` Cinematic; empty where a run named none). */
    referenceQuality: string | null
    /** Every level the reference was timed at on this cell: its mean GPU time, ms. */
    referenceLevels: Record<string, number>
    mean: Judged
    p95: Judged
  }
  smear: Judged
  views: Record<
    string,
    {
      judged: ViewJudged | null
      pictures: string[]
      ran: { ours: boolean; reference: boolean }
      /** What our run of this view drew at as the page resolved it, `null` where not recorded. */
      oursResolved?: CellTiming['resolved']
    }
  >
}

/** The timing of a cell judged: ours against the reference at its FASTEST quality level timed on the
 *  cell (the lower mean GPU time of its levels, `levels` by name: Epic and Cinematic), its p95 that
 *  same level's. */
export function judgeTiming(ours: CellTiming | null, levels: Record<string, CellTiming>) {
  const timed = Object.entries(levels).filter(([, t]) => t.gpuMs)
  const fastest = timed.reduce<[string, CellTiming] | null>(
    (best, entry) => (!best || entry[1].gpuMs!.mean < best[1].gpuMs!.mean ? entry : best),
    null,
  )
  const reference = fastest?.[1] ?? null
  return {
    ours,
    reference,
    referenceQuality: fastest?.[0] ?? null,
    referenceLevels: Object.fromEntries(timed.map(([level, t]) => [level, t.gpuMs!.mean])),
    mean: judgeLower(ours?.gpuMs?.mean, reference?.gpuMs?.mean, TOLERANCES.frameMs),
    p95: judgeLower(ours?.gpuMs?.p95, reference?.gpuMs?.p95, TOLERANCES.frameMs),
  }
}

/** What our run drew at, in a few words (`CellTiming.resolved`): the preset, the render scale the
 *  page holds, the canvas and each internal size with its share of the images; `not recorded`
 *  for a report older than it. */
export function describeResolved(resolved: CellTiming['resolved']) {
  if (!resolved) return 'not recorded'
  const images = Object.values(resolved.drawn).reduce((sum, n) => sum + n, 0)
  const drawn = Object.entries(resolved.drawn)
    .map(([size, n]) => `${size} ${Math.round((100 * n) / images)} %`)
    .join(', ')
  return `preset ${JSON.stringify(resolved.preset)}, render scale ${JSON.stringify(resolved.renderScale)}, canvas ${resolved.canvas ?? '?'}, drawn ${drawn || 'none'}`
}

/** The verdict line of one view of a cell: each measure that both engines have, in a few words. */
export function viewLine(judged: ViewJudged | null) {
  if (!judged) return 'not run on both'
  const parts = [
    ['still noise >8', judged.stillNoise, 3],
    ['trail', judged.trail, 2],
    ['settle (images)', judged.settle, 0],
  ] as const
  const said = parts
    .filter(([, j]) => j.verdict)
    .map(([name, j, digits]) => `${name}: ${verdictText(j, digits)}`)
  return said.length ? said.join('; ') : 'pictures only'
}

/** How many measures came out better, equal and worse, over every cell and view. */
export function tally(cells: readonly CellReport[]) {
  const count = { better: 0, equal: 0, worse: 0 }
  const add = (j: Judged) => j.verdict && count[j.verdict]++
  for (const cell of cells) {
    add(cell.timing.mean)
    add(cell.smear)
    for (const view of Object.values(cell.views))
      if (view.judged) [view.judged.stillNoise, view.judged.trail, view.judged.settle].forEach(add)
  }
  return count
}

const ms = (j: Judged) => (j.verdict ? `${j.ours!.toFixed(2)} / ${j.reference!.toFixed(2)}` : 'n/a')
const word = (j: Judged) =>
  j.verdict
    ? `${j.verdict}${j.ratio && j.verdict !== 'equal' ? ` ${j.ratio.toFixed(2)}×` : ''}`
    : 'n/a'

/** The report as Markdown: the tally, one row a cell, then each cell's families and views. */
export function reportMarkdown(cells: readonly CellReport[]) {
  const t = tally(cells)
  const lines = [
    '# Reference matrix',
    '',
    `Measures judged: ${t.better} better, ${t.equal} equal, ${t.worse} worse (ours against the reference; lower is better for every one).`,
    '',
    '| tier | cell | GPU ms mean ours / ref | verdict | p95 ours / ref | still noise | trail | settle | smear |',
    '|---|---|---|---|---|---|---|---|---|',
  ]
  for (const c of cells) {
    const final = c.views.final?.judged
    lines.push(
      `| ${c.tier} | ${c.name} | ${ms(c.timing.mean)} | ${word(c.timing.mean)} | ${ms(c.timing.p95)} | ${final ? word(final.stillNoise) : 'n/a'} | ${final ? word(final.trail) : 'n/a'} | ${final ? word(final.settle) : 'n/a'} | ${word(c.smear)} |`,
    )
  }
  for (const c of cells) {
    lines.push('', `## ${c.name} (tier ${c.tier}, group ${c.group})`, '', c.description, '')
    const [o, r] = [c.timing.ours?.families ?? {}, c.timing.reference?.families ?? {}]
    const levels = Object.entries(c.timing.referenceLevels)
      .map(([level, mean]) => `${level || 'unnamed'} ${mean.toFixed(2)}`)
      .join(', ')
    lines.push(
      `- frame: ${verdictText(c.timing.mean, 2)} ms mean; p95 ${verdictText(c.timing.p95, 2)}; against the reference's fastest level, ${c.timing.referenceQuality || 'unnamed'} (its levels, ms mean: ${levels || 'none'})`,
    )
    lines.push(`- ours ran at: ${describeResolved(c.timing.ours?.resolved)}`)
    lines.push(
      `- families, ms ours / ref: ${FAMILIES.map((f) => `${f} ${(o[f] ?? 0).toFixed(2)} / ${(r[f] ?? 0).toFixed(2)}`).join(', ')}`,
    )
    lines.push(
      `- history smear (final against no temporal AA, a sixteenth size): ${verdictText(c.smear, 2)}`,
    )
    for (const [view, v] of Object.entries(c.views)) {
      const ran =
        v.ran.ours && v.ran.reference
          ? ''
          : ` (ran: ours ${v.ran.ours}, reference ${v.ran.reference})`
      lines.push(`- ${view}${ran}: ${viewLine(v.judged)}`)
      if (v.ran.ours) lines.push(`  - ours ran at: ${describeResolved(v.oursResolved)}`)
      for (const picture of v.pictures) lines.push(`  - ![${c.name} ${view}](${picture})`)
    }
  }
  return `${lines.join('\n')}\n`
}
