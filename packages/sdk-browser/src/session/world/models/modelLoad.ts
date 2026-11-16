/**
 * A COMPILED MODEL'S READ (`scene.load`): its manifest, its scene tables and graph, its lights and
 * what its partition's root tells of its one cell. Part of the manifest's family
 * (`../../../scene/manifestLoad.ts`, `manifestLoad`), fetched by the first model or session that
 * reads a manifest, which a model's read begins with: no page that loads no model holds it.
 */
import type { AssetScope } from '../../../../../sdk-core/src/contracts/base.ts'
import type { ClusterManifest } from '../../../../../sdk-core/src/contracts/geometry.ts'
import type { JobProgress } from '../../../../../sdk-core/src/runtime/jobs/jobs.ts'
import { byteMeter, unmetered } from '../../../geometry/cluster/byteMeter.ts'
import type { PageCache } from '../../../geometry/streaming/pageCache.ts'
import { createPageStreamer } from '../../../geometry/streaming/pageStreamer.ts'
import { loadImportedLights } from '../../../lighting/importedLights.ts'
import { loadPreparedScene } from '../../../scene/drive/loadScene.ts'
import type { ExplorerScene } from '../../prepare.ts'
import { loadClusterManifest, manifestFamilies } from '../../../scene/manifestRead.ts'
import { keepLights, keepWorldRoots, LoadedModel, type ModelRecord } from './loadedModel.ts'
import type { ModelCell } from './modelCellRead.ts'
import type { TablePartition } from '../../../../../sdk-core/src/scene/core/tablePartition.ts'
import { plannedFiles } from './modelFiles.ts'

/** The record of a model whose manifest `head` names and whose loader read `scene`, and the world
 *  roots the scene opened, which the model keeps apart: the ragdoll the scene tables carry moves
 *  onto the record (`ModelRecord.ragdoll`, left out for none), the framing buffer is the
 *  session's.
 *  @internal */
export function modelRecord(head: Omit<ModelRecord, 'scene' | 'ragdoll'>, scene: ExplorerScene) {
  const { worldRoots, ragdoll, ...shown } = scene
  const record: ModelRecord = { ...head, scene: { ...shown, framingLot: null } }
  if (ragdoll) record.ragdoll = ragdoll
  return { record, worldRoots }
}

/** @internal What `partition`'s root — a model's, its tables beside `base` — tells of its one
 *  cell: its one index page to read, or why it streams by cells; none for a model with no
 *  partition. Nothing is read. */
export function cellOfPartition(
  partition: TablePartition | null,
  base: string,
): ModelCell | undefined {
  if (!partition) return undefined
  if (partition.hlod.cells > 0) return { streams: 'HLOD actors stand for its cells' }
  if (partition.pages.length !== 1) return { streams: 'its cell index spans several pages' }
  const { url, bytes, sha256 } = partition.pages[0].page
  return { page: { url: new URL(url, base).href, bytes, sha256 } }
}

/** The meter that tells `onProgress` the bytes read against the files planned; none without it. */
const progressMeter = (onProgress?: (event: JobProgress) => void) =>
  onProgress
    ? byteMeter((completed, total) =>
        onProgress({ phase: 'bytes', completed, total, message: `${completed} of ${total} bytes` }),
      )
    : unmetered

/** How a world reads a model (`loadModel`). */
export type ModelReading = {
  scope?: AssetScope
  signal?: AbortSignal
  onProgress?: (event: JobProgress) => void
  /** The world's page cache: the model's world roots are read through it, as every session's
   *  pages are. */
  pageCache: PageCache
  /** Told the manifest once read, before the scene it names: the world's running session asks
   *  what the model will draw with (`Engine.foreseeManifest`). */
  onManifest?: (metadata: ClusterManifest) => void
  /** Whether the world's models deform, the deformation module's word: none fetches the
   *  deformation's code ahead while it is off (`manifestFamilies`). None: they do. */
  deforms?: () => boolean
}

/**
 * Reads a compiled model — its manifest, then its source graph (`loadPreparedScene`) — for a world,
 * keeping what its partition's root tells of its one cell (`cellOfPartition`), read only by the
 * first copies of it. The images whose levels its cache baked whole are left unread: every session
 * that draws the model reads those levels from its cache (`materials/texture/textureCaches.ts`).
 * `onProgress` hears `bytes` against the files it reads (`plannedFiles`) as each chunk lands
 * (`byteMeter`), the manifest read, the scene tables read, then each resource the scene reads
 * (`loadPreparedScene`).
 */
export async function loadModel(manifestUrl: string, options: ModelReading): Promise<LoadedModel> {
  const { signal, onProgress } = options
  const meter = progressMeter(onProgress)
  // A scope the page named is enforced; none named, the model is read at the one its pointer
  // declares (`loadClusterManifest`).
  const loaded = await loadClusterManifest(manifestUrl, options.scope, signal, meter)
  manifestFamilies(loaded.metadata, options.deforms?.() !== false)
  const { metadata, metadataUrl, base, declared } = loaded,
    scope = metadata.scope
  options.onManifest?.(metadata)
  onProgress?.({ phase: 'manifest', completed: 1, total: 1, message: `Read ${metadataUrl}` })
  // The model reads its world roots through a queue of its own over the world's page cache, as a
  // session reads through its own: let go once the model is read.
  const queue = createPageStreamer([], base, { cache: options.pageCache, signal })
  /** What its partition's root tells of its one cell, nothing read. */
  let cell: ModelCell | undefined
  const [scene, imported] = await Promise.all([
    loadPreparedScene(
      {
        manifestUrl,
        meter,
        queue,
        onTables: (tables) => {
          meter.plan(plannedFiles(declared, base))
          cell = cellOfPartition(tables.partition, base)
        },
        onPreparation: (event) => onProgress?.({ ...event }),
      },
      metadata,
      base,
      scope,
      signal,
      () => {},
      () => {},
    ).then((read) => {
      // The framing buffer serves a session's first frame; a world frames with its own camera.
      read.framingLot?.release()
      return read
    }),
    loadImportedLights(base, signal, meter),
  ]).finally(() => queue.dispose())
  meter.settle()
  const head = { manifestUrl, metadataUrl, base, metadata, ...(cell && { cell }) }
  const { record, worldRoots } = modelRecord(head, scene)
  const model = new LoadedModel(record)
  keepWorldRoots(model, worldRoots)
  keepLights(model, imported.lights)
  return model
}
