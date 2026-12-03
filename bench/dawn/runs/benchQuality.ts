// The quality a play ran at: every group's level it says (`qualityLevels`), the internal sizes its
// images were drawn at (`DrawnSizes`, `resolvedRun`), and the quality a ghost's references are held
// to (`qualityAsked`). The world is made at the quality `BENCH_QUALITY` and `BENCH_QUALITY_GROUPS`
// ask over the page's own by `../page/pageQuality.ts`.
import { QUALITY_GROUPS } from '../../../packages/sdk-core/src/runtime/renderSettings.ts'
import { qualityGroups } from '../page/pageQuality.ts'

/** What a play reads of its world's quality (`world.quality`). */
export type PlayQuality = { preset?: unknown; get?(group: string): string; levels?(): unknown }

/** Every group's level the world draws at, as the play says it. */
export const qualityLevels = (quality: PlayQuality) =>
  Object.fromEntries(QUALITY_GROUPS.map((group) => [group, quality.get?.(group) ?? null]))

/** The internal size each image of a segment was drawn at (`FrameMetrics.renderWidth`,
 *  `renderHeight`), counted as the frames come: what a page's own render scale resolved to. */
export class DrawnSizes {
  readonly #counts = new Map<string, number>()
  add(metrics: { renderWidth?: number | null; renderHeight?: number | null }) {
    if (!metrics.renderWidth || !metrics.renderHeight) return
    const size = `${metrics.renderWidth}x${metrics.renderHeight}`
    this.#counts.set(size, (this.#counts.get(size) ?? 0) + 1)
  }
  clear() {
    this.#counts.clear()
  }
  /** Each size and the images drawn at it, the most drawn first. */
  counts() {
    return Object.fromEntries([...this.#counts].sort((a, b) => b[1] - a[1]))
  }
}

/** What a segment ran at as the page resolved it (#1598): the quality's preset and every group's
 *  level, whether its quality lists each level's settings (`listsLevels`: only then are the page's
 *  own kept over a group set over the preset, `../page/pageQuality.ts` `keepPageSettings`), the
 *  render scale the world holds (a number, or the page's own rule, `auto` or a range), the canvas
 *  it drew to, and the internal sizes its images were drawn at. */
export function resolvedRun(
  world: unknown,
  canvas: { width: number; height: number } | null,
  sizes: DrawnSizes,
) {
  const { quality, renderScale } = world as { quality?: PlayQuality; renderScale?: unknown }
  return {
    preset: quality?.preset ?? null,
    levels: quality ? qualityLevels(quality) : null,
    listsLevels: typeof quality?.levels === 'function',
    renderScale: renderScale ?? null,
    canvas: canvas ? `${canvas.width}x${canvas.height}` : null,
    drawn: sizes.counts(),
  }
}

/** The quality a ghost's reference and its live plays are held to have run at: the preset, and the
 *  groups set over it in one order whatever the order asked; `null` where none is asked. */
export function qualityAsked(env: NodeJS.ProcessEnv) {
  if (!env.BENCH_QUALITY) return null
  const groups = Object.entries(qualityGroups(env.BENCH_QUALITY_GROUPS)).sort(([a], [b]) =>
    a.localeCompare(b),
  )
  return groups.length
    ? `${env.BENCH_QUALITY} ${JSON.stringify(Object.fromEntries(groups))}`
    : env.BENCH_QUALITY
}
