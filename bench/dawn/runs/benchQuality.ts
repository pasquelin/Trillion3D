// The quality a play runs at, over the page's own: `BENCH_QUALITY`, a preset's name or `auto` (the
// engine's own rule, `world.quality.preset`), and `BENCH_QUALITY_GROUPS`, the levels some groups ran
// at in a browser — `{"shadows":"fine","indirectLight":"max"}` —, each set over the preset as a page
// sets one (`world.quality.set`), which no preset and no hardware benchmark then changes: a play
// draws what a browser showed, whatever the benchmark finds in Node. The play says every group's
// level it ran at (`qualityLevels`).
import { QUALITY_GROUPS } from '../../../packages/sdk-core/src/runtime/renderSettings.ts'

/** What a play reads and writes of its world's quality (`world.quality`). */
export type PlayQuality = {
  preset?: unknown
  set?(group: string, level: string): void
  get?(group: string): string
}

/** The levels `BENCH_QUALITY_GROUPS` asks, by group: none where it is unset; refused by name where
 *  it is no JSON object of levels. A group or a level the engine does not name is refused by the
 *  engine's own check, by name, when it is set. */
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

/** Writes the quality `env` asks over the page's: the preset, then each group's level over it. */
export function askQuality(quality: PlayQuality, env: NodeJS.ProcessEnv) {
  if (env.BENCH_QUALITY) quality.preset = env.BENCH_QUALITY
  for (const [group, level] of Object.entries(qualityGroups(env.BENCH_QUALITY_GROUPS)))
    quality.set?.(group, level)
}

/** Every group's level the world draws at, as the play says it. */
export const qualityLevels = (quality: PlayQuality) =>
  Object.fromEntries(QUALITY_GROUPS.map((group) => [group, quality.get?.(group) ?? null]))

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
