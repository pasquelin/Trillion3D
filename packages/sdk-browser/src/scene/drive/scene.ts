import { cpuNow, msSince } from '../../diagnostic/time/stopwatch.ts'
import { sum } from '../../../../math/src/scalar/quantile.ts'
import { meshes } from '../meshes.ts'
import { assertFiniteTransform } from '../host/world/matrices.ts'
import { replicateInstances } from '../replicateInstances.ts'
import { hostBoundsLot, hostWorldBounds } from '../host/world/bounds.ts'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import type { ClusterManifest } from '../../../../sdk-core/src/contracts/geometry.ts'
import { createMultiplyLot } from '../../geometry/decode/batchRuntime.ts'
import { mathBatchModule } from '../../geometry/decode/batchState.ts'
import type { MeasuredWorldOptions } from '../../session/options.ts'
import type { ExplorerEmitters } from '../../session/session.ts'
import { resourceProgress } from './resourceProgress.ts'
import { openWorldRoots } from '../../geometry/hlod/worldRoots.ts'
import type { PageQueue } from '../../geometry/streaming/types.ts'
import { loadPreparedSceneTables } from '../tables.ts'
import { buildPreparedScene } from '../host/prepared/build.ts'
import { createPartitionCells } from '../../geometry/partition/cells.ts'
import type { ByteMeter } from '../../geometry/cluster/byteMeter.ts'
import type { PreparedSceneTables } from '../../../../sdk-core/src/scene/core/tableContracts.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { hostWorldPlacements } from '../host/world/placements.ts'
import { graphDraws } from '../../geometry/selection/drawSource.ts'
import {
  assertAnimationBanks,
  decodeAnimationBanks,
  type AnimationBanks,
} from '../../../../sdk-core/src/scene/core/animationBanks.ts'
import { createBankClock } from '../../../../sdk-core/src/world/animation/engine.ts'
import { ownBuffer } from '../../../../sdk-core/src/runtime/ownBuffer.ts'
import { readWhole } from '../../geometry/hlod/worldRuns.ts'
/** The cells' row machinery and decoder, lent to the copies of a model's one cell
 *  (`../../geometry/partition/cellCopyKit.ts`): their family imports none of this chunk's modules. */
export { cellCopyKit } from '../../geometry/partition/cellCopyKit.ts'

/** What a load that counts bytes adds: the meter of each read, and who hears the tables read. */
type Metered = {
  meter?: ByteMeter
  onTables?: (tables: PreparedSceneTables) => void
  /** The queue the scene's world roots and its animation banks are read through, bound to it: the
   *  session's it loads for, or — a world's model, before any session — one of its own over its
   *  world's page cache. */
  queue: PageQueue
}

/** What one prepared scene's load reads and reports through. */
type SceneLoad = {
  options: MeasuredWorldOptions & Metered
  metadata: ClusterManifest
  base: string
  scope: string
  signal: AbortSignal | undefined
  diagnose: ExplorerEmitters['diagnose']
}

/** The scene tables, heard as soon as read (`onTables`, `onPreparation`), and when the read began
 *  and ended. */
async function readTables({ options, base, signal }: SceneLoad) {
  const readAt = cpuNow()
  const { tables, bytes } = await loadPreparedSceneTables(base, signal, options.meter)
  const buildAt = cpuNow()
  signal?.throwIfAborted()
  options.onTables?.(tables)
  options.onPreparation?.({
    phase: 'tables',
    completed: 1,
    total: 1,
    message: 'Read the scene tables',
  })
  return { tables, bytes, readAt, buildAt }
}

/** The scene's animation banks (`animation-banks.bin`), `null` for a scene with none: its
 *  manifest entry checked before a byte is asked, the file read whole through the load's queue —
 *  checked against the length and digest that entry gives, as the world's HLOD table is
 *  (`readWhole`) — and decoded, with the clock their tracks play by. */
async function readBanks(load: SceneLoad): Promise<AnimationBanks | null> {
  const { options, metadata, base, signal } = load
  const entry = metadata.animationBanks
  if (entry === undefined) return null
  assertAnimationBanks(entry)
  const { queue } = options
  const url = new URL(entry.url, base).href
  const page = { url, bytes: entry.bytes, sha256: entry.sha256 }
  const decoded = decodeAnimationBanks(
    ownBuffer(await readWhole(queue, page, signal ?? queue.signal)),
    url,
  )
  return { ...decoded, clock: createBankClock(decoded) }
}

/** The scene the tables build and the world roots it opens, the top pinned when no partition
 *  places it, its banked objects playing the tracks of `banks`. Images whose chain is baked whole
 *  are not read: a white pixel stands in their place, and the engine reads their levels from the
 *  cache. */
async function buildScene(
  load: SceneLoad,
  tables: PreparedSceneTables,
  banks: AnimationBanks | null,
) {
  const { options, metadata, base, scope, signal, diagnose } = load
  const [built, worldRoots] = await Promise.all([
    buildPreparedScene({
      tables,
      metadata,
      base,
      signal,
      track: resourceProgress(options, diagnose, scope, signal),
      meter: options.meter,
      readRange: options.queue.readRange,
      banks,
    }),
    openWorldRoots(metadata, base, options.queue, { signal }),
  ])
  // The world's HLOD actors wear their flattened materials, surfaces of this scene.
  if (worldRoots) worldRoots.wear(await built.hlodSurfaces())
  if (metadata.textures)
    diagnose('preparation', `Images read from the cache: ${built.bakedImages}`, {
      kind: 'preparation',
      phase: 'resources',
      bakedImages: built.bakedImages,
      scope,
    })
  return { built, worldRoots }
}

type Built = Awaited<ReturnType<typeof buildScene>>

/** The cells a partition reads by distance; they place rows replicas would share, so a
 *  partitioned scene is not replicated. */
function partitionsOf(
  tables: PreparedSceneTables,
  { built, worldRoots }: Built,
  base: string,
  replicas: number,
) {
  if (tables.partition && replicas > 1)
    throw new EngineError('UNSUPPORTED_SCENE_UPDATE', 'a partitioned scene is not replicated', {
      replicas,
    })
  return tables.partition
    ? [
        createPartitionCells({
          partition: tables.partition,
          base,
          root: built.source,
          parents: built.nodes,
          meshes: built.placed,
          streamed: built.streamed,
          world: worldRoots,
        }),
      ]
    : []
}

/** Says the scene built: its counts, the bytes of its tables and how long reading and building
 *  took. */
function reportPrepared(
  { diagnose, scope }: SceneLoad,
  read: Awaited<ReturnType<typeof readTables>>,
  textures: number,
) {
  const { tables, bytes, readAt, buildAt } = read
  diagnose('prepared-scene', 'Scene built from the cache tables', {
    kind: 'preparation',
    scope,
    nodes: tables.nodes.length,
    placements: sum([...(tables.partition?.totals.values() ?? [])]),
    materials: tables.materials.length,
    textures,
    bytes,
    readMs: buildAt - readAt,
    buildMs: msSince(buildAt),
  })
}

/** No non-finite pose enters the engine: each mesh world matrix is read from the transform tree
 *  after one frame pass. Without this refusal, a host NaN would come out as a darkened surface at
 *  the bottom of the lighting shader, far from its cause. */
function assertFinitePoses(source: Object3D) {
  const worlds = hostWorldPlacements(source)
  for (const mesh of meshes(source)) assertFiniteTransform(worlds.of(mesh).elements, mesh.name)
}

/** `source` copied `replicas` times (`replicateInstances`). Load buffers, reserved before they are
 *  written and returned as soon as they are read: the host boxes of the scene, only when
 *  replication asks for them, then replica matrices. Reserve by lot, never per frame. */
async function replicated(
  source: Object3D,
  associations: Built['built']['associations'],
  replicas: NonNullable<MeasuredWorldOptions['replicaCount']>,
) {
  const boundsLot = replicas > 1 ? await hostBoundsLot(source) : null
  const preparedBounds = replicas > 1 ? hostWorldBounds(source, undefined, boundsLot) : undefined
  const instances = replicas > 1 ? await createMultiplyLot(replicas * meshes(source).length) : null
  const copied = replicateInstances(source, associations, replicas, preparedBounds, instances)
  instances?.release()
  boundsLot?.release()
  return copied
}

/** What `loadPreparedScene` hands back: the scene, replicated as the options ask, and what is
 *  read of its cache. */
function loadedScene(parts: {
  built: Built['built']
  source: Object3D
  banks: Awaited<ReturnType<typeof readBanks>>
  worldRoots: Built['worldRoots']
  replicas: number
  metadata: ClusterManifest
  base: string
  partitions: ReturnType<typeof partitionsOf>
  framingLot: Awaited<ReturnType<typeof hostBoundsLot>>
  ragdoll: PreparedSceneTables['ragdoll']
}) {
  const { built, source, banks, worldRoots, replicas, metadata, base, partitions, framingLot } =
    parts
  const { associations, ranks, shown } = built
  return {
    /** The root of the scene's nodes, replicated as the options ask. */
    source,
    /** The meshes and primitives each node of the scene stands for, by node. */
    associations,
    /** What the scene draws, one source for each drawn node in the graph's order. */
    draws: graphDraws(source, associations),
    /** The cache the scene's textures come from: the glTF rank of each, the image each shows, the
     *  manifest naming their chains and the folder its levels are read against
     *  (`materials/texture/textureCaches.ts`). */
    textureCaches: [{ ranks, shown, metadata, base }],
    /** The first rank of its meshes among a world's: none, its cache stands alone. */
    meshOffset: undefined as number | undefined,
    /** The lot the camera framing takes the scene's bounds in, `null` when no node is bounded;
     *  the caller returns it. */
    framingLot,
    /** The cells a partitioned scene is read by, none when the scene is not partitioned. */
    partitions,
    /** The clips the file plays (#357). */
    clips: built.clips,
    /** The animation banks its instanced skinned objects play, with their clock; `null` for a
     *  scene with none. */
    banks,
    /** The world roots the scene holds, bound to each session's queue and counted in its CPU
     *  budget. */
    worldRoots: worldRoots ? [worldRoots] : [],
    /** Each glTF node's host node, by its source index — a partition renumbers the table, and a
     *  node a cell places in its stead has none —; none when the scene is replicated: replicas copy
     *  it. */
    nodes: replicas > 1 ? null : built.sourced,
    /** The source ranks of the animated nodes the core keeps whose mesh a cell draws
     *  (`TableNode.streamed`): with the ranks `nodes` holds none for, the nodes the cells draw. */
    streams: built.streams,
    /** The ragdoll the compile fitted to the skin, its parts on the source ranks of its bones;
     *  `null` for none (`PreparedSceneTables.ragdoll`). */
    ragdoll: parts.ragdoll,
  }
}

/** Builds the scene a cache prepared: its tables and its animation banks, read together, then the
 *  files the tables name. `options.meter` counts the bytes of each as they arrive, `onTables`
 *  hears the tables before those files are read; `onPreparation` hears the tables read, then each
 *  resource. */
export async function loadPreparedScene(
  options: MeasuredWorldOptions & Metered,
  metadata: ClusterManifest,
  base: string,
  scope: string,
  signal: AbortSignal | undefined,
  diagnose: ExplorerEmitters['diagnose'],
  registerSource: (source: Object3D) => void,
) {
  const load: SceneLoad = { options, metadata, base, scope, signal, diagnose }
  // The module the load's lots run in starts loading here and overlaps with the scene's, which
  // lasts much longer; a refusal is told where the lots wait for it, below.
  const mathBatch = mathBatchModule()
  mathBatch.catch(() => {})
  // The scene is built from the cache alone: its tables, its animation banks, the binary of the
  // document it draws and the images they locate.
  const [read, banks] = await Promise.all([readTables(load), readBanks(load)])
  const { tables } = read
  const scene = await buildScene(load, tables, banks)
  const { built, worldRoots } = scene
  const { associations, ranks } = built
  const replicas = options.replicaCount ?? 1
  const partitions = partitionsOf(tables, scene, base, replicas)
  reportPrepared(load, read, ranks.size)
  registerSource(built.source)
  assertFinitePoses(built.source)
  signal?.throwIfAborted()
  await mathBatch
  const source = await replicated(built.source, associations, replicas)
  // Camera framing takes these same bounds on the FINAL scene: its buffer is reserved here,
  // at the size it has once replicated, and returned by the caller.
  const framingLot = await hostBoundsLot(source)
  return loadedScene({
    ...{ built, source, banks, worldRoots, replicas },
    ...{ metadata, base, partitions, framingLot, ragdoll: tables.ragdoll },
  })
}
