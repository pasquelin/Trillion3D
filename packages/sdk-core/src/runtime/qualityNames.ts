import { minOf } from '../../../math/src/sequence/lists.ts'
/**
 * The names of the quality a page asks, with no import: the presets, the resolution modes, the
 * least scale a page asks, the engine's own resolution, which the panel's Auto writes, and that
 * resolution left to the frame budget. The quality table (`qualityLevels.ts`), the render scale
 * (`renderScaleOption.ts`), `world.quality` and the profiler panel's resolution and quality rows
 * read them here: a page that never opens the panel loads nothing more for them.
 */

/** The presets, coarsest first: each sets every group to the level of its own name. */
export const QUALITY_PRESETS = ['smooth', 'balanced', 'fine', 'max', 'cinematic'] as const
/** A preset: every group at the level of its name. */
export type QualityPreset = (typeof QUALITY_PRESETS)[number]

/**
 * The resolution modes: the fraction of the display, per axis, each asks — the public ratios of
 * the upscalers, 1.5×, 1.7×, 2× and 3× (the D3 names: Native, Sharp, Mixed, Fast, Turbo), each
 * drawn at its own fraction, fixed or as a dynamic scale's maximum (`MIN_RENDER_SCALE`).
 */
export const RESOLUTION_MODES = {
  native: 1,
  sharp: 1 / 1.5,
  mixed: 1 / 1.7,
  fast: 1 / 2,
  turbo: 1 / 3,
} as const
/** A resolution mode. */
export type ResolutionMode = keyof typeof RESOLUTION_MODES
/** The resolution modes' names, the native first. */
export const RESOLUTION_MODE_NAMES = Object.keys(RESOLUTION_MODES) as readonly ResolutionMode[]

/** The least render scale a page asks, fixed or as a dynamic one's bounds: the coarsest resolution
 *  mode's, a third of the display per axis (the upscalers' Ultra Performance), so every mode is
 *  drawn at its own fraction. The temporal resolve rebuilds any ratio down to it, its jitter cycle
 *  lengthened with the ratio (`upscalePhases`). */
export const MIN_RENDER_SCALE = minOf(Object.values(RESOLUTION_MODES))

/** The engine's own resolution, the one a page that asks no render scale draws at: the display's
 *  default fraction (`displayResolutionFraction`), as the reference's screen percentage follows
 *  the display's resolution, held while it shows 30 images a second — whole sixteenths of it under
 *  it below (the engine's guard). Read where the page asked none; written, it clears the page's
 *  scale. */
export const STANDARD_RESOLUTION = { mode: 'native', standard: true } as const

/** The engine's own resolution made dynamic, the render scale `'auto'`: the frame budget picks the
 *  scale between the controller's floor and the display's default fraction, the share the view
 *  calls for. The native mode made dynamic, `{ mode: 'native', dynamic: true }`, is another: the
 *  budget picks between half the display and all of it. */
export const AUTO_RESOLUTION = { mode: 'native', standard: true, dynamic: true } as const
