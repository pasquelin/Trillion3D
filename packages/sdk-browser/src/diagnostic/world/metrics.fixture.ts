// The explorer's metrics of an engine whose frames publish what a test gives.
import { createExplorerMetrics } from './metrics.ts'
import type { ClusterManifest } from '../../../../sdk-core/src/contracts/geometry.ts'
import type { MeasuredWorldOptions } from '../../session/options.ts'
import type { Engine } from '../../session/engine/types.ts'
import type { PageStreaming } from '../../geometry/streaming/pageStreamer.ts'

const streamer = {
  stats: () => ({
    evictions: 0,
    loaded: 0,
    bytesRead: 0,
    requested: 0,
    loading: 0,
    hits: 0,
    misses: 0,
  }),
} as unknown as PageStreaming
/** What an engine publishes of every frame (`EngineMetrics`), unmeasured. */
const HELD = {
  clusters: null,
  selectedTriangles: null,
  residentPages: null,
  geometryAllocationBytes: null,
  drawCalls: 0,
}

/** The sample of an engine whose next frame publishes `frame.published`. */
export function metricsHarness() {
  const frame: { published: object } = { published: HELD }
  const engine = { metrics: () => frame.published } as unknown as Engine
  const metrics = createExplorerMetrics(
    engine,
    {} as ClusterManifest,
    {} as MeasuredWorldOptions,
    streamer,
    0,
    0,
    () => ({
      loaded: 0,
      pageBytesRead: 0,
      streamingError: null,
    }),
  )
  /** Publishes `published` as the engine's next frame and copies it. */
  const fill = (published: object) => {
    frame.published = { ...HELD, ...published }
    metrics.fillMetrics()
  }
  return { metricsScratch: metrics.metricsScratch, fill }
}
