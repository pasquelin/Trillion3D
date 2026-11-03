/**
 * The names of the quality a page asks, with no import: the presets, the resolution modes, the
 * least scale the engine draws a fixed resolution at, the resolution that leaves the scale to the
 * frame budget, and the engine's own, which the panel's Auto writes. The quality table (`qualityLevels.ts`), the render scale
 * (`renderScaleOption.ts`), `world.quality` and the profiler panel's resolution and quality rows
 * read them here: a page that never opens the panel loads nothing more for them.
 */

/** The presets, coarsest first: each sets every group to the level of its own name. */
export const QUALITY_PRESETS = ['smooth', 'balanced', 'fine', 'max', 'cinematic'] as const
/** A preset: every group at the level of its name. */
export type QualityPreset = (typeof QUALITY_PRESETS)[number]

/**
 * The resolution modes: the fraction of the display, per axis, each asks — the public ratios of
 * the upscalers, 1.5×, 1.7×, 2× and 3× (the D3 names: Native, Sharp, Mixed, Fast, Turbo). A fixed
 * scale is drawn at `MIN_RENDER_SCALE` at least, so a mode below it is drawn at that floor, not at
 * its own fraction (`drawsResolutionMode`).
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

/** Smallest fixed render scale, and the controller's floor where the display's default is √½ or
 *  more (`autoFloor`, `renderScaleOption.ts`): half the display per axis. */
export const MIN_RENDER_SCALE = 0.5

/** Whether the engine draws `mode`, fixed, at the fraction it asks: a fixed scale is kept at
 *  `MIN_RENDER_SCALE` at least (`renderScaleBounds`). */
export const drawsResolutionMode = (mode: ResolutionMode) =>
  RESOLUTION_MODES[mode] >= MIN_RENDER_SCALE

/** The resolution that leaves the scale to the frame budget: the native mode, dynamic — the render
 *  scale `'auto'`. */
export const AUTO_RESOLUTION = { mode: 'native', dynamic: true } as const

/** The engine's own resolution, the one a page that asks no render scale draws at: the display's
 *  default fraction (`displayResolutionFraction`), fixed, as the reference's screen percentage
 *  follows the display's resolution. Read where the page asked none; written, it clears the
 *  page's scale. */
export const STANDARD_RESOLUTION = { mode: 'native', standard: true } as const

/** Whether `resolution` (`QualityResolution`) asks the frame budget's own scale, the render scale
 *  `'auto'`: dynamic, at most the display's own. */
export const asksAutoResolution = (resolution: {
  readonly mode: ResolutionMode
  readonly scale?: number
  readonly dynamic?: boolean
}) => resolution.dynamic === true && (resolution.scale ?? RESOLUTION_MODES[resolution.mode]) === 1
