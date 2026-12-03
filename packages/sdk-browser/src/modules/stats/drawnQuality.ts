import type { QualityLevel } from '../../../../sdk-core/src/runtime/qualityLevels.ts'
import type {
  QualityPreset,
  ResolutionMode,
} from '../../../../sdk-core/src/runtime/qualityNames.ts'
import {
  QUALITY_GROUPS,
  type QualityGroup,
} from '../../../../sdk-core/src/runtime/renderSettings.ts'
import type { QualityResolution } from '../../session/world/quality.ts'
import type { QualityHardware } from '../../session/world/qualityHardware.ts'

/** What the instruments' report reads of the world it watches (`drawnQuality`): `world.quality`
 *  and `world.renderScale` as the engine gives them, each member a stand-in world may lack. */
interface DrawnWorld {
  readonly renderScale?: number
  readonly quality?: {
    readonly preset: QualityPreset | 'auto' | 'custom'
    readonly resolution: QualityResolution
    get?(group: QualityGroup): QualityLevel
    asked?(group: QualityGroup): string | { min?: QualityLevel; max?: QualityLevel }
    readonly hardware?: QualityHardware | null
    readonly renderSize?: { width: number; height: number } | null
  }
}

/** The quality an image was drawn at, as the instruments' report says it
 *  (`StatsInstrumentsReport.quality`): read when the report is made, never at a frame. */
export interface DrawnQuality {
  /** The preset as `world.quality.preset` says it: a preset's name; `auto`, each group at the level
   *  the hardware benchmark gave it; `custom` once a group the page set differs from the preset. */
  readonly preset: QualityPreset | 'auto' | 'custom'
  /** Each group's level the world draws at (`world.quality.get`), in the engine's order of its
   *  groups (`QUALITY_GROUPS`); `null` where the world reads none. */
  readonly groups: Readonly<Record<QualityGroup, QualityLevel>> | null
  /** Each group the page bounds (`world.quality.asked`) with its bounds, each a level, `null` where
   *  the page gave none, in the engine's order of its groups: it draws the preset's level brought
   *  within them (`groups`); `{}` where no group is bounded, `null` where the world reads none.
   *  The report of an engine before them has none. */
  readonly bounds?:
    | {
        readonly [G in QualityGroup]?: {
          readonly min: QualityLevel | null
          readonly max: QualityLevel | null
        }
      }
    | null
  /** What the hardware benchmark found (`world.quality.hardware`): its indices and each group's
   *  level they give; `null` while none is known — a named preset reads none and runs none. */
  readonly hardware: QualityHardware | null
  /** The resolution the page asks (`world.quality.resolution`), every field written out: `standard`
   *  the engine's own (the display's default fraction), `scale` `null` where the mode's own. */
  readonly resolution: {
    readonly mode: ResolutionMode
    readonly scale: number | null
    readonly dynamic: boolean
    readonly standard: boolean
  }
  /** The last image before the report: its size in pixels before it was rebuilt to the display
   *  (`world.quality.renderSize`) and its render scale (`world.renderScale`); `null` before one. A
   *  dynamic resolution moves them from image to image: these are the last image's. */
  readonly render: {
    readonly width: number
    readonly height: number
    readonly scale: number | null
  } | null
}

type ReadQuality = NonNullable<DrawnWorld['quality']>

/** Each group's level `quality` draws at, `null` where it reads none. */
function levelsOf(quality: ReadQuality) {
  if (!quality.get) return null
  const levels = {} as Record<QualityGroup, QualityLevel>
  for (const group of QUALITY_GROUPS) levels[group] = quality.get(group)
  return levels
}

/** Each group `quality` bounds with its bounds, every field written out; `null` where it reads
 *  none. */
function boundsOf(quality: ReadQuality) {
  if (!quality.asked) return null
  const bounds: Record<string, NonNullable<DrawnQuality['bounds']>[QualityGroup]> = {}
  for (const group of QUALITY_GROUPS) {
    const ask = quality.asked(group)
    if (typeof ask === 'object') bounds[group] = { min: ask.min ?? null, max: ask.max ?? null }
  }
  return bounds
}

/**
 * The quality `world` draws at as the instruments' report holds it (`DrawnQuality`): the preset,
 * each group's level and the bounds of those the page bounds, what the hardware benchmark found,
 * the resolution asked and the last image's size and scale; `null` for a world with no quality.
 * Each member is read from the engine as the call is made — `world.quality` keeps its members on
 * its prototype, which a copy would not see —, so a report says the levels as they stand; no frame
 * reads anything for it.
 */
export function drawnQuality(world: DrawnWorld): DrawnQuality | null {
  const { quality } = world
  if (!quality) return null
  const { mode, scale, dynamic, standard } = quality.resolution
  const size = quality.renderSize ?? null
  return {
    preset: quality.preset,
    groups: levelsOf(quality),
    bounds: boundsOf(quality),
    hardware: quality.hardware ?? null,
    resolution: {
      mode,
      scale: scale ?? null,
      dynamic: dynamic ?? false,
      standard: standard === true,
    },
    render: size && { width: size.width, height: size.height, scale: world.renderScale ?? null },
  }
}
