// The qualities a site play's tests read (`quality.test.ts`, `report.test.ts`): the levels a
// benchmark gives and a quality as the panel's report says it.
import type { DrawnQuality } from '../../../packages/sdk-browser/src/modules/stats/index.ts'

export type Levels = NonNullable<DrawnQuality['groups']>

/** The levels a benchmark of graphics index 60 and processor index 30 gives. */
export const LEVELS: Levels = {
  viewDistance: 'balanced',
  edgeSmoothing: 'fine',
  imageEffects: 'fine',
  shadows: 'balanced',
  textures: 'fine',
  effects: 'balanced',
  indirectLight: 'fine',
  foliage: 'fine',
}

/** A quality as the panel's report says it: under `auto`, at `groups`, the engine's own
 *  resolution, its last image at half the display; `more` over it. */
export const drawn = (groups: Levels = LEVELS, more: Partial<DrawnQuality> = {}): DrawnQuality => ({
  preset: 'auto',
  groups,
  hardware: null,
  resolution: { mode: 'native', scale: null, dynamic: false, standard: true },
  render: { width: 1317, height: 886, scale: 0.5 },
  ...more,
})
