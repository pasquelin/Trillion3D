// The quality a play runs at, over the page's own: `BENCH_QUALITY`, a preset's name or `auto` (the
// engine's own rule, `world.quality.preset`), and `BENCH_QUALITY_GROUPS`, the levels some groups ran
// at in a browser — `{"shadows":"fine","indirectLight":"max"}`, the line the site play prints
// (`bench/runner/sitePlay/quality.ts` `benchEnvironment`) taken as it is. Both are in place as the
// page's world is made (`qualityOptions`, `../page/benchWorld.ts`), before the page's script goes
// on, as a browser's benchmark result is: what the page sets afterwards holds, and what it set with
// the world is written again over the groups' levels (`keepPageSettings`). No benchmark changes a
// group set so. The play says every group's level it ran at (`qualityLevels`).
import { QUALITY_GROUPS } from '../../../packages/sdk-core/src/runtime/renderSettings.ts'
import { memberOf } from '../../../packages/sdk-core/src/runtime/settingFamilies.ts'

/** What a play reads of its world's quality (`world.quality`). */
export type PlayQuality = { preset?: unknown; get?(group: string): string }

/** The levels `BENCH_QUALITY_GROUPS` asks, by group: none where it is unset; refused by name where
 *  it is no JSON object of levels. A group or a level the engine does not name is refused by the
 *  engine's own check, by name, when the world is made. */
export function qualityGroups(text: string | undefined): Record<string, string> {
  if (!text) return {}
  let read: unknown = null
  try {
    read = JSON.parse(text)
  } catch {
    // Refused below, by name.
  }
  const levels = read && typeof read === 'object' && !Array.isArray(read) ? Object.values(read) : []
  if (!levels.length || levels.some((level) => typeof level !== 'string'))
    throw new Error(
      `BENCH_QUALITY_GROUPS: ${text}: a JSON object of groups' levels, e.g. {"shadows":"fine"}`,
    )
  return read as Record<string, string>
}

/** The page's world options with the quality `env` asks over the page's own quality: its preset,
 *  and each group's level over it (`quality.groups`), the world made at them. */
export function qualityOptions(options: Record<string, unknown>, env: NodeJS.ProcessEnv) {
  const groups = qualityGroups(env.BENCH_QUALITY_GROUPS)
  if (!env.BENCH_QUALITY && !Object.keys(groups).length) return options
  const own = (options.quality ?? {}) as { groups?: Record<string, string> }
  const preset = env.BENCH_QUALITY ? { preset: env.BENCH_QUALITY } : {}
  return { ...options, quality: { ...own, ...preset, groups: { ...own.groups, ...groups } } }
}

/** What a world offers to keep the page's settings: its quality's table — each group's settings at
 *  each level, and the family of each setting (`world.quality.levels()`) —, and its families'
 *  writers by member (`world.shadows = {…}`). */
type KeptWorld = Record<string, unknown> & {
  quality?: {
    levels?(): {
      groups: Record<string, Record<string, Record<string, unknown>>>
      families: Record<string, string>
    }
  }
}

/**
 * Writes again, through its family (`world.shadows = { shadowNearLevels: 2 }`), each setting the
 * page made its world with that belongs to a group `env` sets over the preset: a group set over the
 * preset writes every setting of its own (`world.quality.set`), the page's among them, which in a
 * browser hold over the levels its benchmark gave. Refused by name by an engine whose quality lists
 * no levels.
 */
export function keepPageSettings(
  world: KeptWorld,
  options: Record<string, unknown>,
  env: NodeJS.ProcessEnv,
) {
  const named = Object.keys(qualityGroups(env.BENCH_QUALITY_GROUPS))
  if (!named.length) return
  const levels = world.quality?.levels?.()
  if (!levels)
    throw new Error(
      "BENCH_QUALITY_GROUPS: this engine's world.quality lists no levels: the page's settings cannot be kept over them",
    )
  for (const group of named)
    for (const name of Object.keys(levels.groups[group]?.max ?? {}))
      if (Object.hasOwn(options, name))
        world[memberOf(levels.families[name])] = { [name]: options[name] }
}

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
 *  level, the render scale the world holds (a number, or the page's own rule, `auto` or a range),
 *  the canvas it drew to, and the internal sizes its images were drawn at. */
export function resolvedRun(
  world: unknown,
  canvas: { width: number; height: number } | null,
  sizes: DrawnSizes,
) {
  const { quality, renderScale } = world as { quality?: PlayQuality; renderScale?: unknown }
  return {
    preset: quality?.preset ?? null,
    levels: quality ? qualityLevels(quality) : null,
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
