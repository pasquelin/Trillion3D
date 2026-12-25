import type { MeshFile } from '../lighting/meshFiles.ts'
import type { AssetScope, CameraPose, StablePreview } from '../../../sdk-core/src/contracts/base.ts'
import type { FrameMetrics } from '../../../sdk-core/src/contracts/metrics.ts'
import { RASTER_BACKGROUND } from '../geometry/pages/raster.ts'
import type { Engine } from '../session/engine/types.ts'
import type { MemoryBudgets } from '../session/memory/pools.ts'
import type { PlacementRows } from '../placement/rows/rows.ts'
import type { PlacementLink } from '../placement/compose/gpuCompose.ts'
import type { AlphaChange } from '../placement/engineSceneUpdates.ts'
import type { DrawSource } from '../geometry/selection/drawSource.ts'
import type { ClusterManifest, Primitive } from '../../../sdk-core/src/contracts/geometry.ts'
import type { SessionRuntime } from '../frame/schedule/sessionRuntime.ts'

type Inputs = {
  check: () => void
  engine: Engine
  render: (pose?: CameraPose) => FrameMetrics
  flush: () => Promise<void>
  capture: () => Promise<Uint8Array>
  scope: AssetScope
  /** The size the session draws at (`rt.setup.viewport`): a capture's. */
  viewport: readonly [number, number]
  partitionsJoin: SessionRuntime['partitionsJoin']
}

/** What the session draws of `poses`, one image each, at the size it draws at, bottom row first. */
function viewRenderer(inputs: Inputs) {
  const { check, engine, render, flush, capture, scope, viewport } = inputs
  return async (poses: readonly CameraPose[]): Promise<StablePreview[]> => {
    check()
    const views: StablePreview[] = []
    for (const pose of poses) {
      render(pose)
      await flush()
      const rgba = await capture()
      views.push({
        scope,
        origin: 'bottom-left',
        rgba: rgba.slice(),
        // The size it was drawn at: a capture never presents, so the canvas may not have taken it.
        width: viewport[0],
        height: viewport[1],
        backend: engine.id,
      })
    }
    return views
  }
}

/** The rows, compositions and vertices a world rewrites in place, and the buffers it grows. */
function placementUpdates(check: () => void, engine: Engine) {
  return {
    /** Rows `from` to `to` of an instance buffer the session holds were written. */
    updatePlacements: (rows: PlacementRows, from: number, to: number) => (
      check(),
      engine.updatePlacements(rows, from, to)
    ),
    /** The runs of rows `pairs` holds of an instance buffer the session holds were written. */
    updatePlacementRuns: (rows: PlacementRows, pairs: ArrayLike<number>, runs: number) => (
      check(),
      engine.updatePlacementRuns(rows, pairs, runs)
    ),
    /** Rows of an instance buffer the session holds hold the instance another row held
     *  (`Engine.followPlacements`). */
    followPlacements: (
      rows: PlacementRows,
      moves: ArrayLike<number>,
      count: number,
      from?: PlacementRows,
    ) => (check(), engine.followPlacements?.(rows, moves, count, from)),
    /** Rows `links` follow `parent` (`Engine.composePlacements`). */
    composePlacements(
      parent: object,
      world: ArrayLike<number>,
      links: readonly PlacementLink[],
      whole: boolean,
    ) {
      check()
      return engine.composePlacements(parent, world, links, whole)
    },
    /** Whether it grows each of `from` to `capacity` rows (`Engine.growsInPlace`). */
    growsInPlace: (from: readonly PlacementRows[], capacity: number) =>
      engine.growsInPlace(from, capacity),
    /** An instance buffer the session holds was replaced by a larger one (`placement/growth/growth.ts`). */
    growPlacements: (from: PlacementRows, to: PlacementRows) => (
      check(),
      engine.growPlacements(from, to)
    ),
    /** A dynamic geometry's lists were rewritten in place (#573); false when the engine cannot
     *  take it, and only a new session will draw them. */
    updateVertices: (...change: Parameters<Engine['updateVertices']>) => (
      check(),
      engine.updateVertices(...change)
    ),
    vertexBytes: (...change: Parameters<Engine['vertexBytes']>) => engine.vertexBytes(...change),
  }
}

/** The caches of the models a session joins and lets go of while it runs. */
const cacheJoins = (check: () => void, engine: Engine) => ({
  /** The caches a joining model's textures come from (`Engine.addTextureCaches`). */
  addTextureCaches: (caches: Parameters<NonNullable<Engine['addTextureCaches']>>[0]) => (
    check(),
    engine.addTextureCaches?.(caches)
  ),
  /** The caches whose meshes the scene draws (`Engine.followMeshFiles`): never refused, a session
   *  closed reads none. */
  followMeshFiles: (files: readonly MeshFile[]) => engine.followMeshFiles?.(files),
})

/** The sources a world joins to the session while it runs, and lets go of: a mesh's, a model's,
 *  its world DAG's. */
function sourceJoins(check: () => void, engine: Engine) {
  return {
    /** Whether the session takes nothing any more (`Engine.stopped`): asked once a join ended,
     *  whatever the session's state, never refused. */
    stopped: () => !!engine.stopped?.(),
    /** A source the session was not opened with draws a primitive it holds (`Engine.addPlacements`). */
    addPlacements: (source: DrawSource, primitive: Primitive) => (
      check(),
      engine.addPlacements?.(source, primitive) ??
        Promise.resolve('the engine takes no source in place')
    ),
    /** A source draws no more: its records are let go, and its pages with the last source of its
     *  primitive (`Engine.releasePlacements`); none on an engine that cannot, which keeps them
     *  till its close. */
    releasePlacements:
      engine.releasePlacements &&
      ((source: DrawSource) => (check(), engine.releasePlacements!(source))),
    /** A model's manifest was read, its sources to join later (`Engine.foreseeManifest`): never
     *  refused — a session closed meanwhile asks nothing —, a model's read never failing on it. */
    foreseeManifest: (metadata: Pick<ClusterManifest, 'primitives'>) =>
      engine.foreseeManifest?.(metadata),
    /** Whether a source joined in place draws with all its pages (`Engine.sourceResident`); none
     *  on an engine that cannot tell, which merges nothing (`session/world/assemblies`). */
    sourceResident:
      engine.sourceResident &&
      ((rows: PlacementRows, row: number) => (check(), engine.sourceResident!(rows, row))),
    /** How a source joined in place draws: resident, given up for good, or missing
     *  (`Engine.sourcePages`). */
    sourcePages:
      engine.sourcePages &&
      ((rows: PlacementRows, row: number) => (check(), engine.sourcePages!(rows, row))),
    /** How a row a mesh waits on its hand-over to draws under the camera's last readback
     *  (`Engine.sourceAsked`). */
    sourceAsked:
      engine.sourceAsked &&
      ((rows: PlacementRows, row: number) => (check(), engine.sourceAsked!(rows, row))),
    /** A row a mesh waited on its hand-over to, let go before it: the camera's cut walks it no more
     *  (`Engine.sourceLetGo`). */
    sourceLetGo:
      engine.sourceLetGo &&
      ((rows: PlacementRows, row: number) => (check(), engine.sourceLetGo!(rows, row))),
    /** The packed pages a source joined in place draws from (`Engine.sourceSpan`). */
    sourceSpan:
      engine.sourceSpan &&
      ((rows: PlacementRows, row: number) => (check(), engine.sourceSpan!(rows, row))),
    /** The sources whose join landed join the cut now (`Engine.joinLanded`). */
    joinLanded: () => (check(), engine.joinLanded?.()),
    ...cacheJoins(check, engine),
    /** The world DAG a model joined with is drawn from now on (`Engine.addWorldRoots`). */
    addWorldRoots: (roots: Parameters<NonNullable<Engine['addWorldRoots']>>[0]) => (
      check(),
      engine.addWorldRoots?.(roots) ?? Promise.resolve(undefined)
    ),
  }
}

/** The partitions a world's models bring, joined to the session while it runs: placed for its view
 *  (`prime`), then followed by each frame (`follow`) — or no more (`leave`). */
function partitionJoins(check: () => void, join: Inputs['partitionsJoin']) {
  return {
    /** The index pages of `cells` catalogued, their roots counted and bound, the cells the view
     *  reaches placed (`primePartitions`): before the rows they place are handed to the engine —
     *  or, a model placed again, under its growth, the engine reading them already. */
    preparePartitions: (...args: Parameters<Inputs['partitionsJoin']['prime']>) => (
      check(),
      join.prime(...args)
    ),
    followPartitions: (...args: Parameters<Inputs['partitionsJoin']['follow']>) => (
      check(),
      join.follow(...args)
    ),
    leavePartitions: (...args: Parameters<Inputs['partitionsJoin']['leave']>) => (
      check(),
      join.leave(...args)
    ),
  }
}

/** The scene changes the engine takes in place, without preparing the session again. */
export function createExplorerSceneApi(inputs: Inputs) {
  const { check, engine } = inputs
  return {
    /**
     * Sets the engine's memory pools during the session — what a settings slider calls. The
     * engine keeps what fits in the new pool, and the report says what it really holds (`clamp`
     * when the value was brought back) and what the setting cost.
     */
    async setMemoryBudgets(budgets: MemoryBudgets) {
      check()
      return engine.setMemoryBudgets(budgets)
    },
    ...placementUpdates(check, engine),
    ...sourceJoins(check, engine),
    ...partitionJoins(check, inputs.partitionsJoin),
    /** Bounced light on or off in the session, at the next frame. */
    setBounce(on: boolean) {
      check()
      engine.setBounce(on)
    },
    /** The clear colour behind the scene, `0xrrggbb` or the default, at the next frame. */
    setClearColor(hex = RASTER_BACKGROUND) {
      check()
      engine.setClearColor(hex)
    },
    /** Host surfaces rewritten in place are read again. `values` false says only their textures
     *  moved, `alpha` that their alpha mode or cutoff did (`Engine.refreshMaterials`). */
    refreshMaterials: (values = true, alpha?: AlphaChange) => {
      check()
      engine.refreshMaterials(values, alpha)
    },
    renderViews: viewRenderer(inputs),
  }
}
