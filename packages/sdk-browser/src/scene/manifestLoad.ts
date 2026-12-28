import { served } from '../geometry/streaming/served.ts'
import { cpuNow, msSince } from '../diagnostic/time/stopwatch.ts'
import {
  assertCacheIdentity,
  assertCachePointer,
  assertCacheReady,
  assertCacheRoot,
  EngineError,
} from '../../../sdk-core/src/contracts/cache.ts'
import { DEFAULT_SCOPE, type AssetScope } from '../../../sdk-core/src/contracts/base.ts'
import { isRecord } from '../../../sdk-core/src/contracts/nameMatch.ts'
import { readPagedManifest } from '../../../sdk-core/src/manifest/paged.ts'
import type { ClusterManifest } from '../../../sdk-core/src/contracts/geometry.ts'
import { fetchVerified } from '../geometry/cluster/pages.ts'
/** The proven read of a cache file, lent to the families that read one beside a model's manifest
 *  once it is loaded (`../session/world/models/modelCell.ts`): none of them imports its chunk. */
export { fetchVerified }
/** A compiled model's read (`scene.load`), which begins with its manifest's: of this family. */
export { loadModel } from '../session/world/models/modelLoad.ts'
import { checked } from '../geometry/cluster/checked.ts'
import { unmetered, type ByteMeter } from '../geometry/cluster/byteMeter.ts'
import { readVoxelLevels, type VoxelLevels } from '../geometry/cluster/voxelLevels.ts'

async function jsonResource(
  url: string,
  signal: AbortSignal | undefined,
  meter: ByteMeter,
): Promise<{
  value: Record<string, unknown>
  details: Details
  bytes: number
}> {
  const response = meter.read(await checked(url, signal), url),
    contentType = response.headers.get('content-type') ?? ''
  const details = { url, status: response.status, contentType }
  if (!/^application\/(?:[\w.-]+\+)?json(?:;|$)/i.test(contentType))
    throw new EngineError(
      'INVALID_JSON_RESPONSE',
      `${url}: expected JSON, HTTP ${response.status}, type ${contentType || 'absent'}`,
      details,
    )
  // `response.json()` parses the bytes without ever materialising the text; the declared length is
  // enough for the diagnostic, and reading the body twice to count would cost more than it reports.
  const declared = Number(response.headers.get('content-length'))
  let value: unknown
  try {
    value = await response.json()
  } catch {
    throw new EngineError(
      'INVALID_JSON_RESPONSE',
      `${url}: invalid JSON, HTTP ${response.status}, type ${contentType}`,
      details,
    )
  }
  if (!isRecord(value))
    throw new EngineError(
      'INVALID_JSON_RESPONSE',
      `${url}: expected JSON object, HTTP ${response.status}, type ${contentType}`,
      details,
    )
  return {
    value: value as Record<string, unknown>,
    details,
    bytes: Number.isFinite(declared) ? declared : 0,
  }
}

type Details = { url: string; status: number; contentType: string }
/** `error`, an engine's refusal, naming the resource that was refused in its message and keeping its
 *  HTTP details, which is what a host reads in a failure. */
function refusedAt(error: unknown, details: Details) {
  if (!(error instanceof EngineError)) return error
  return new EngineError(
    error.code,
    `${details.url}: ${error.message}, HTTP ${details.status}, type ${details.contentType}`,
    { ...error.details, ...details },
  )
}
/** The public checks know the format, not the response that carried it: `refusedAt` names it. */
function located<T>(check: () => T, details: Details): T {
  try {
    return check()
  } catch (error) {
    throw refusedAt(error, details)
  }
}

/** Throws a refusal of the manifest's pages: one that could not be read already names its own
 *  address; what a page holds is refused at the manifest's, `details`. */
const pageRefusal = (details: Details) => (error: unknown) => {
  throw (error as EngineError).details?.url ? error : refusedAt(error, details)
}

/** What the manifest cost to obtain: `json*` its root, `binary*` its pages and their column files,
 *  read and decoded. Reported as a diagnostic so a campaign can measure it. */
interface ManifestTiming {
  jsonBytes: number
  binaryBytes: number
  pointerMs: number
  jsonMs: number
  binaryMs: number
  totalMs: number
}
export interface LoadedManifest {
  pointer: Record<string, unknown>
  metadata: ClusterManifest
  metadataUrl: string
  base: string
  /** The length the manifest's `files` declare, by address: where a load's byte plan looks up
   *  the files it reads. Empty for a cache that declares none. */
  declared: ReadonlyMap<string, number>
  /** The voxel levels read into its primitives (`readVoxelLevels`); none for a cache without. */
  voxelLevels?: VoxelLevels
  timing: ManifestTiming
}

/** The length of each file the manifest's `files` list, by address. */
function declaredFiles(value: Record<string, unknown>, metadataUrl: string) {
  const files = new Map<string, number>()
  const listed = (value.files ?? {}) as Record<string, { bytes?: unknown } | undefined>
  for (const [name, file] of Object.entries(listed))
    if (typeof file?.bytes === 'number' && file.bytes > 0)
      files.set(new URL(name, metadataUrl).href, file.bytes)
  return files
}

/**
 * Reads the preparation pointer, then the cache it names. The `requested` scope is enforced when
 * the host names one — a pointer or a cache of another scope is refused by name —; left
 * undefined, the scope the pointer declares is the one read, and the cache is held to it.
 *
 * The cache's `clusters.json` is a root of fixed size, checked before anything else is fetched;
 * its pages and their column files are read side by side, each verified against its slot, and the
 * columns mapped, never parsed (`readPagedManifest`). `meter` counts each file read here as it
 * arrives; the load that holds it plans the files it reads next.
 */
export async function loadClusterManifest(
  manifestUrl: string,
  requested: AssetScope | undefined,
  signal?: AbortSignal,
  meter: ByteMeter = unmetered,
): Promise<LoadedManifest> {
  const started = cpuNow()
  const pointerResource = await jsonResource(manifestUrl, signal, meter),
    pointer = pointerResource.value
  const pointerMs = msSince(started)
  const declared = requested ?? (pointer as { scope?: AssetScope } | null)?.scope
  const pointerTarget = located(
    () => assertCachePointer(pointer, declared ?? DEFAULT_SCOPE),
    pointerResource.details,
  )
  const metadataUrl = new URL(pointerTarget, new URL(manifestUrl, location.href)).href
  const jsonStart = cpuNow()
  const metadataResource = await jsonResource(metadataUrl, signal, meter),
    value = metadataResource.value
  const jsonMs = msSince(jsonStart)
  // Readiness, scope and format are settled before the pages are worth a request. A pointer
  // that declares no scope leaves the cache's own to be read.
  const scope = declared ?? (value.scope as AssetScope)
  located(() => assertCacheRoot(value, scope), metadataResource.details)
  const binaryStart = cpuNow()
  let binaryBytes = 0
  const read = async (page: { url: string; bytes: number; sha256: string }) => {
    const url = new URL(page.url, metadataUrl).href
    const bytes = await fetchVerified(url, page, signal, meter)
    binaryBytes += bytes.byteLength
    return new Uint8Array(bytes)
  }
  const base = new URL('.', metadataUrl).href
  const metadata = await readPagedManifest(value, read).catch(pageRefusal(metadataResource.details))
  located(() => {
    assertCacheReady(metadata, scope)
    assertCacheIdentity(metadata)
  }, metadataResource.details)
  const voxelLevels = await readVoxelLevels(metadata, metadataUrl, signal, meter)
  // Its voxel levels' bundles are served while the manifest lives: what draws them holds it.
  if (voxelLevels) served.releaseWith(metadata, voxelLevels.urls)
  return {
    pointer,
    metadata,
    metadataUrl,
    base,
    voxelLevels,
    declared: declaredFiles(metadata as unknown as Record<string, unknown>, metadataUrl),
    timing: {
      jsonBytes: metadataResource.bytes,
      binaryBytes,
      pointerMs,
      jsonMs,
      binaryMs: msSince(binaryStart),
      totalMs: msSince(started),
    },
  }
}
