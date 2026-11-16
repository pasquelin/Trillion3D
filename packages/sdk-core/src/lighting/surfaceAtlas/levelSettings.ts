import { readSetting, resolveSettingsStamped } from '../../contracts/settingRules.ts'
import {
  SURFACE_ATLAS_RULES,
  type SurfaceAtlasOptions,
  type SurfaceAtlasSettings,
} from '../../contracts/surfaceAtlasOptions.ts'
import {
  VIEW_PROBE_LEVELS,
  SURFACE_ATLAS_LEVEL_ROWS,
  type ViewProbeLevel,
} from '../../bounce/viewProbeLevels.ts'

/** The rows of the levels as lists of their fields and values, made once: a reading each image allocates nothing. */
const ROWS = Object.fromEntries(
  VIEW_PROBE_LEVELS.map((level) => [level, Object.entries(SURFACE_ATLAS_LEVEL_ROWS[level])]),
) as Record<ViewProbeLevel, [string, number | boolean][]>

/** The level each reading of `resolveSurfaceAtlasSettings` was last made at. */
const readAt = new WeakMap<SurfaceAtlasSettings, ViewProbeLevel>()

/**
 * The surface atlas's settings of `options` at the level of global illumination `level`, written in `into`: each setting a host names as it
 * names it, the others the level's row (`SURFACE_ATLAS_LEVEL_ROWS`) where it holds one, else the setting's default, which is the
 * highest levels' row.
 */
export function resolveSurfaceAtlasSettings(
  options: SurfaceAtlasOptions,
  level: ViewProbeLevel,
  into: SurfaceAtlasSettings,
) {
  // Read again only after a write (`resolveSettingsStamped`): each image asks them.
  resolveSettingsStamped(SURFACE_ATLAS_RULES, options, into)
  const named = options as Record<string, unknown>
  const out = into as Record<string, number | boolean>
  // The row of the level last read wrote over what its settings give: another level gives them back.
  const before = readAt.get(into)
  if (before !== undefined && before !== level)
    for (const [field] of ROWS[before])
      out[field] = readSetting(
        SURFACE_ATLAS_RULES,
        options,
        field as keyof typeof SURFACE_ATLAS_RULES,
      )
  readAt.set(into, level)
  for (const [field, value] of ROWS[level]) if (named[field] == null) out[field] = value
  return into
}
