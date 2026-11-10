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
import { loadClusterManifest } from '../../../scene/manifestRead.ts'
import { keepLights, keepWorldRoots, LoadedModel } from './loadedModel.ts'
import type { ModelCell } from './modelCellRead.ts'
import type { TablePartition } from '../../../../../sdk-core/src/scene/core/tablePartition.ts'
import { plannedFiles } from './modelFiles.ts'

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
  const { worldRoots, ...shown } = scene
  const model = new LoadedModel({
    manifestUrl,
    metadataUrl,
    base,
    metadata,
    scene: { ...shown, framingLot: null },
    ...(cell && { cell }),
  })
  keepWorldRoots(model, worldRoots)
  keepLights(model, imported.lights)
  return model
}
