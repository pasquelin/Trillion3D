import type { Engine } from '../../session/engine/types.ts'
import { createDrawFrame, createPageAsks } from './draw.ts'
import type { createSessionState, SessionState } from './sessionState.ts'
import { createExplorerMetrics } from '../../diagnostic/world/metrics.ts'
import type { PreparedExplorer } from '../../session/prepare.ts'
import { primeFirstView } from '../../session/sessionScene.ts'
import { holdPartitions } from '../../session/pageSources.ts'
import type { PartitionCells } from '../../geometry/partition/cells.ts'
import type { WorldRootsHold } from '../../geometry/hlod/worldRoots.ts'
import { createExplorerRender } from './render.ts'
import type { ExplorerSession } from '../../session/session.ts'
import { createExplorerStreaming } from '../../scene/drive/streaming.ts'
import { createPartitionFrame } from '../../scene/drive/partitionFrame.ts'
import { resolveWorldStreaming } from '../../../../sdk-core/src/contracts/worldStreamingOptions.ts'
import { partitionStreaming } from '../../modules/worldPartition/world/engine.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'

type Inputs = {
  prepared: PreparedExplorer
  /** The partitions the session opened with: its frame follows them, as any that join after. */
  partitions: readonly PartitionCells[]
  host: ReturnType<typeof createSessionState>
  engine: Engine
}

/** Partitions joining the session while it runs: their pages catalogued, their roots counted and
 *  bound, the cells the view reaches placed, as the open does (`prepareExplorer`) — those of a
 *  model placed again (`placedAgain`), whose rows the engines read already for its other
 *  placements, under the frames' growth and update. */
function partitionJoins(
  session: ExplorerSession,
  prepared: PreparedExplorer,
  followCells: ReturnType<typeof createPartitionFrame>,
) {
  const { camera, pageSources } = prepared
  const { streamer } = pageSources
  return {
    async prime(
      cells: readonly PartitionCells[],
      roots: readonly WorldRootsHold[],
      placedAgain = false,
    ) {
      holdPartitions(streamer, cells, roots)
      appendAll(prepared.worldRoots, roots)
      await primeFirstView(session, { partitions: cells }, camera, streamer, {
        streaming: partitionStreaming(prepared.context, session.options.partition),
        running: placedAgain ? followCells.running : undefined,
      })
    },
    follow: followCells.follow,
    leave: followCells.leave,
  }
}

/** The cells the session places each frame, over its streaming settings — the HLOD actors off
 *  where its world's partition module says so (`partitionStreaming`) — and the HLOD cell it shows
 *  (`SessionState.hlodCell`) as they stand. */
function cellFrame(
  prepared: PreparedExplorer,
  { onPartitionOutgrown: renew, partition }: ExplorerSession['options'],
  engine: Engine,
  state: Pick<SessionState, 'hlodCell'>,
) {
  const { camera, pageSources, frameBudget } = prepared
  // The session's streaming settings as they stand, read by their resolvers at each frame into one
  // object, which each cell frame copies at once (`cells.ts`).
  const streamingNow = resolveWorldStreaming()
  return createPartitionFrame({
    streamer: pageSources.streamer,
    camera,
    engine,
    renew,
    budget: frameBudget,
    streaming: () => partitionStreaming(prepared.context, partition, streamingNow),
    hlodCell: () => state.hlodCell,
    partition,
  })
}

/** The session's frame: its metrics, its page streaming, the cells it places and its draw, or the
 *  frame it lives without its image (`live`). */
export function createSessionFrame(session: ExplorerSession, inputs: Inputs) {
  const { options, metadata } = session
  const { prepared, host, engine } = inputs
  const { camera, pageSources, frameBudget, hostBytes } = prepared
  const { pageIdByUrl, streamer } = pageSources
  const { state, lookAtTarget, check, setPose } = host
  const { metricsScratch, profiler, fillMetrics } = createExplorerMetrics(
    engine,
    metadata,
    options,
    streamer,
    state.loaded,
    state.pageBytesRead,
    () => ({
      loaded: state.loaded,
      pageBytesRead: state.pageBytesRead,
      streamingError: streaming.error,
    }),
  )
  const streaming = createExplorerStreaming(session, {
    streamer,
    engine,
    state,
    budget: frameBudget,
  })
  // The pages the engine lacks, asked by a frame drawn after its image and by one lived without it.
  const askPages = createPageAsks({ streamer, streaming, engine })
  const drawFrame = createDrawFrame({
    ...{ camera, streamer, engine, askPages, hostBytes },
    drawViews: options.drawViews,
  })
  const followCells = cellFrame(prepared, options, engine, state)
  // The partitions the session opened with are followed as any that join after: the frame alone
  // holds them, and lets go of each once it leaves (#1286).
  followCells.follow(inputs.partitions)
  const partitionsJoin = partitionJoins(session, prepared, followCells)
  const { render, live } = createExplorerRender(session, {
    check,
    followCells,
    guides: options.guides,
    state,
    engine,
    lookAtTarget,
    setPose,
    streaming,
    frameBudget,
    drawFrame,
    askPages,
    fillMetrics,
    metricsScratch,
    profiler,
    pageIdByUrl,
    streamer,
  })
  return { render, live, profiler, streaming, followCells, partitionsJoin }
}
