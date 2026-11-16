import type { ClusterManifest } from '../../../../sdk-core/src/contracts/geometry.ts'
import { assertSidecarSection } from '../../../../sdk-core/src/contracts/sidecarSection.ts'
import {
  VOLUMETRIC_LIGHTMAP_FIRST_VERSION,
  VOLUMETRIC_LIGHTMAP_VERSION,
} from '../../../../sdk-core/src/contracts/writtenFormats.ts'
import {
  parseVolumetricLightmap,
  parseVolumetricLightmapCell,
  type VolumetricLightmapCell,
  type VolumetricLightmapCellData,
  type VolumetricLightmapData,
} from '../../../../sdk-core/src/lighting/volumetricLightmapFile.ts'
import type { ByteMeter } from '../../geometry/cluster/byteMeter.ts'
import { ONE_REQUEST } from '../../geometry/cluster/checked.ts'
import type { ReadRange } from '../../geometry/cluster/ranged.ts'
import {
  forgettingRead,
  readBase,
  readSidecar,
  sidecarAnnounced,
  verifiedPart,
  type ForgettingReader,
} from '../../geometry/cluster/sidecarFile.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import { bakedLightRuns } from './world/gate.ts'

/** The manifest's `volumetricLightmap` section: a section of a version no engine reads throws
 *  `UNSUPPORTED_FORMAT`, one that names no file `INVALID_CACHE`. A file of the first version has all
 *  its bricks in its layers; one of the second names the bytes always read (`baseBytes`,
 *  `baseSha256`) and keeps the finest bricks apart, by cell. */
const assertLightmapSection = (section: unknown) =>
  assertSidecarSection(
    section,
    [VOLUMETRIC_LIGHTMAP_FIRST_VERSION, VOLUMETRIC_LIGHTMAP_VERSION],
    'volumetric lightmap',
    false,
  ) as
    | (ReturnType<typeof assertSidecarSection> & { baseBytes?: number; baseSha256?: string })
    | undefined

/** A lightmap read and the reader of its cells (none where all its bricks are in its layers). */
export interface ReadLightmap {
  readonly data: VolumetricLightmapData
  /** The bricks of `cell`, read by a Range of the file and checked against its SHA-256. */
  readonly readCell?: (
    cell: VolumetricLightmapCell,
    signal?: AbortSignal,
  ) => Promise<VolumetricLightmapCellData>
}

/**
 * THE SCENE'S VOLUMETRIC LIGHTMAP (`volumetric-lightmap.bin`, the manifest's `volumetricLightmap`
 * section). A file with no cells is read once beside the manifest, verified against the size and
 * digest the manifest announces for it, and parsed (`parseVolumetricLightmap`). One with cells is
 * read as its always-loaded part alone, verified against `baseSha256`; its cells are read later,
 * each by a Range through the page cache's `readRange`, and checked against their own digest. A cache
 * whose job baked none has neither the section nor the file, and none is read. The layers are views
 * into the file's bytes, which stay alive with them.
 */
async function readVolumetricLightmap(
  metadata: ClusterManifest,
  base: string,
  signal: AbortSignal | undefined,
  meter: ByteMeter,
  readRange: ReadRange,
): Promise<ReadLightmap | undefined> {
  const section = assertLightmapSection(
    (metadata as unknown as { volumetricLightmap?: unknown }).volumetricLightmap,
  )
  if (!section) return undefined
  if (section.baseBytes === undefined || section.baseSha256 === undefined) {
    // The section is checked above, once: the read takes it as it stands.
    const file = await readSidecar(
      metadata,
      'volumetricLightmap',
      () => section,
      base,
      signal,
      meter,
    )
    return file && { data: parseVolumetricLightmap(new Uint8Array(file.bytes)) }
  }
  const url = new URL(section.file, base).href
  const verify = (buffer: ArrayBuffer, bytes: number, sha256: string, what: string) =>
    verifiedPart(url, buffer, bytes, sha256, `volumetric lightmap: ${what}`)
  const buffer = await readBase(url, section.baseBytes, signal, meter)
  await verify(buffer, section.baseBytes, section.baseSha256, 'a corrupt base')
  const data = parseVolumetricLightmap(new Uint8Array(buffer))
  const sky = !!data.skyBentNormal
  const readCell = async (cell: VolumetricLightmapCell, own?: AbortSignal) => {
    const bytes = await readRange(url, cell.offset, cell.bytes, {
      attempts: ONE_REQUEST,
      signal: own ?? signal,
    })
    return parseVolumetricLightmapCell(
      await verify(bytes, cell.bytes, cell.sha256, 'a corrupt cell'),
      cell,
      sky,
    )
  }
  return { data, readCell: data.cells ? readCell : undefined }
}

/** The reader of a cache's lightmap (`volumetricLightmapReader`): read at the first call and kept, a
 *  rejection too, until `forget` lets it go — the baked light module stopped, the layers being views
 *  into the file's bytes —, a download still under way aborted: the next call reads and verifies the
 *  file again. */
export type VolumetricLightmapReader = ForgettingReader<ReadLightmap | undefined>

/**
 * THE READER OF THE SCENE'S VOLUMETRIC LIGHTMAP (`readVolumetricLightmap`), called as the session
 * opens while the baked light module runs (`lightmapAtOpen`), by the frame once the module starts
 * again (`volumetricLightmapOf`), and again after `forget`. A cache whose job baked none has no
 * section: no reader, and nothing is read.
 */
export function volumetricLightmapReader(
  metadata: ClusterManifest,
  base: string,
  signal: AbortSignal | undefined,
  meter: ByteMeter,
  readRange: ReadRange,
): VolumetricLightmapReader | undefined {
  if (!sidecarAnnounced(metadata, 'volumetricLightmap')) return undefined
  return forgettingRead(
    (own) => readVolumetricLightmap(metadata, base, own, meter, readRange),
    signal,
  )
}

/** The lightmap a session opens with: read beside the manifest, before the engine is made — its first
 *  image lit by it, as before the module —, while the baked light module runs (`bakedLightRuns`);
 *  none while it is off, nothing read: the frame asks the reader once the module starts. */
export const lightmapAtOpen = (
  gated: Pick<EngineContext, 'bakedLightGate'>,
  read: VolumetricLightmapReader | undefined,
) => (bakedLightRuns(gated) ? read?.() : undefined)
