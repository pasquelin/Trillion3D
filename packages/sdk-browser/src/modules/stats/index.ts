// The stats module's face for a page's own kit (`knip.config.ts` names it): its start, its handle
// and options, the panel's corner, instruments and captures, and the world it watches. The engine
// reads the module through its `engine.ts` (`check:module-borders`).
export { startStats, type StatsHandle, type StatsOptions } from './startStats.ts'
export type { StatsSource } from './collect.ts'
export type { StatsCorner } from './panel/layout.ts'
export type { StatsInstruments, StatsInstrumentsReport } from './panel/panel.ts'
export type { DrawnQuality } from './drawnQuality.ts'
export type { ImageFigures } from '../../../../sdk-core/src/modules/stats/shownImage.ts'
export type {
  CaptureCut,
  CaptureOptions,
  CaptureRun,
  Definition,
  Progress,
} from './panel/capture.ts'
export type { SeriesOptions } from './panel/series.ts'
