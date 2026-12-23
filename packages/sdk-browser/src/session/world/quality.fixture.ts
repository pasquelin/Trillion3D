// The world quality under test: the engine's levels with two groups written as a level would, over fresh settings.
import {
  QUALITY_LEVELS,
  type QualityLevels,
} from '../../../../sdk-core/src/runtime/qualityLevels.ts'
import type { RenderScale } from '../../frame/scale/renderScaleOption.ts'
import { createWorldQuality, type WorldQualityOptions } from './quality.ts'
import { createWorldSettings } from './settings.ts'
import type { QualityBenchmark } from '../../modules/benchmark/engine.ts'

export const WORLD_SETTINGS = createWorldSettings().table

/** A resolution as read, its `standard` (not enumerable) written out. */
export const asRead = <R extends { standard?: true }>(r: R) => ({ ...r, standard: r.standard })

/** The engine's table, with the edge smoothing's and the view distance's levels written as a level
 *  of S35 would: the mechanism is proven on values it can see. */
const LEVELS: QualityLevels = {
  ...QUALITY_LEVELS,
  edgeSmoothing: {
    smooth: { antialiasing: 'off' },
    balanced: {},
    fine: {},
    max: {},
    cinematic: {},
  },
  viewDistance: {
    smooth: { ...QUALITY_LEVELS.viewDistance.smooth, pixelError: 8 },
    balanced: { ...QUALITY_LEVELS.viewDistance.balanced, pixelError: 4 },
    fine: { ...QUALITY_LEVELS.viewDistance.fine, pixelError: 1 },
    max: {},
    cinematic: QUALITY_LEVELS.viewDistance.cinematic,
  },
}

/** The next turn of the loop: a benchmark's answer has landed. */
export const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

/** The quality over fresh settings, its render scale `asked` (the page's none by default), the
 *  benchmark `benchmark` (none by default), its shadows module on as `shadowsRun` says (on). */
export function quality(
  options?: WorldQualityOptions,
  asked: RenderScale | undefined = undefined,
  benchmark?: QualityBenchmark,
  shadowsRun?: () => boolean,
) {
  const settings = createWorldSettings()
  const frame = {
    last: null as { renderWidth: number | null; renderHeight: number | null } | null,
  }
  const scale = {
    asked: () => asked,
    ask: (next: RenderScale | undefined) => void (asked = next),
    drawn: () => frame.last,
  }
  return {
    settings,
    frame,
    ...createWorldQuality(settings, scale, options, LEVELS, benchmark, shadowsRun),
  }
}
