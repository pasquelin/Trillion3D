import type { ClusterManifest } from '../../../../sdk-core/src/contracts/geometry.ts'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import type { ByteMeter } from './byteMeter.ts'
import { checked } from './checked.ts'
import { fetchVerified } from './pages.ts'
import { verifiedRun } from './verified.ts'
import { signalWith } from '../../../../sdk-core/src/runtime/followSignal.ts'
import { ABANDONED } from '../../../../sdk-core/src/runtime/abandoned.ts'
import { earlierSidecarKey } from '../../../../sdk-core/src/contracts/renamedNames.ts'

/**
 * A SIDECAR FILE OF A CACHE (`meshImprints.bin`, `distanceFields.bin`, `baked-light-volume.bin`, the voxel
 * levels): the file the manifest's section `key` announces, read once beside the manifest at `base` and
 * verified against the size and digest the manifest's `files` lists for it (`fetchVerified`), with the
 * section `assertSection` accepts (the format's own check, which throws on a section it cannot read).
 * None for a cache whose manifest has no such section: a scene that builds none writes neither. A
 * cache of the formats before the renames of its sections names them as they were (`sidecarSection`).
 */
export async function readSidecar<S extends { readonly file: string }>(
  metadata: ClusterManifest,
  key: string,
  assertSection: (section: unknown) => S | undefined,
  base: string,
  signal: AbortSignal | undefined,
  meter: ByteMeter,
): Promise<{ section: S; bytes: ArrayBuffer } | undefined> {
  const found = announcedSidecar(metadata, key, assertSection)
  if (!found) return undefined
  const { section, announced } = found
  const bytes = await fetchVerified(new URL(section.file, base).href, announced, signal, meter)
  return { section, bytes }
}

/** The manifest's section `key`, or the one it had in the earlier cache formats (`earlierSidecarKey`);
 *  undefined where it has neither. */
export function sidecarSection(metadata: ClusterManifest, key: string): unknown {
  const sections = metadata as unknown as Readonly<Record<string, unknown>>
  const earlier = earlierSidecarKey(key)
  return sections[key] ?? (earlier === undefined ? undefined : sections[earlier])
}

/** Whether the manifest announces a sidecar `key` at all — a section of that name, its contents
 *  checked by whoever reads it —: a cache whose job made none has no reader of it. */
export const sidecarAnnounced = (metadata: ClusterManifest, key: string) =>
  sidecarSection(metadata, key) !== undefined

/** What the manifest says of the sidecar `key`: its section and the size and digest of its file, none where it has no section. A section
 *  `assertSection` refuses, or whose file `files` does not list, throws. */
export function announcedSidecar<S extends { readonly file: string }>(
  metadata: ClusterManifest,
  key: string,
  assertSection: (section: unknown) => S | undefined,
) {
  const listed = metadata as ClusterManifest & {
    files?: Record<string, { bytes: number; sha256: string }>
  }
  const section = assertSection(sidecarSection(metadata, key))
  if (!section) return undefined
  const announced = listed.files?.[section.file]
  if (!announced)
    throw new EngineError('INVALID_CACHE', `${section.file}: the manifest lists no such file`, {})
  return { section, announced }
}

/** A read a module lets go of at its stop (`forgettingRead`): made at the first call and kept, a
 *  rejection too, until `forget`. */
export type ForgettingReader<T> = (() => Promise<T>) & { forget(): void }

/**
 * A read its module lets go of when it stops: `read` made at the first call, under a signal of its
 * own that `signal` aborts too — both made then: a reader never read makes neither —, and kept — a
 * rejection too —, until `forget` lets that read go, what it read with it, and aborts it where it is
 * still under way: the next call reads again, the one read then under way.
 */
export function forgettingRead<T>(
  read: (signal: AbortSignal) => Promise<T>,
  signal: AbortSignal | undefined,
): ForgettingReader<T> {
  let current: { own: AbortController; read: Promise<T> } | undefined
  const reader = () => {
    if (current) return current.read
    const own = new AbortController()
    current = { own, read: read(signalWith(own.signal, signal)) }
    return current.read
  }
  return Object.assign(reader, {
    forget() {
      // A read under way stops: its rejection lands where its asker, gone, says nothing. What
      // announced it still does: a read let go is made again at the next call.
      current?.own.abort(ABANDONED)
      current = undefined
    },
  })
}

/**
 * The reader of a sidecar its module lets go of when it stops: its file read beside the manifest
 * (`readSidecar`) and `parse`d at the first call, kept, a rejection too, until `forget` lets that
 * read go, its bytes with it, and aborts a download still under way (`forgettingRead`): the next
 * call reads and verifies the file again. No reader for a cache whose manifest has no such section,
 * and nothing is read.
 */
export function forgettingSidecarReader<S extends { readonly file: string }, T>(
  metadata: ClusterManifest,
  key: string,
  assertSection: (section: unknown) => S | undefined,
  parse: (bytes: Uint8Array<ArrayBuffer>, section: S) => T,
  base: string,
  signal: AbortSignal | undefined,
  meter: ByteMeter,
): ForgettingReader<T> | undefined {
  if (!sidecarAnnounced(metadata, key)) return undefined
  return forgettingRead(
    (own) =>
      readSidecar(metadata, key, assertSection, base, own, meter).then((file) =>
        parse(new Uint8Array(file!.bytes), file!.section),
      ),
    signal,
  )
}

/** The first `bytes` of the file at `url`, by a Range: a server that answers the whole file gives
 *  its first bytes, which the check then is made on. */
export async function readBase(
  url: string,
  bytes: number,
  signal: AbortSignal | undefined,
  meter: ByteMeter,
) {
  const response = await checked(url, signal, undefined, {
    headers: { Range: `bytes=0-${bytes - 1}` },
  })
  const buffer = await meter.read(response, url).arrayBuffer()
  signal?.throwIfAborted()
  return buffer.byteLength === bytes ? buffer : buffer.slice(0, bytes)
}

/** The `bytes` of a part of the file at `url` that `buffer` holds, checked against the `sha256` its
 *  manifest section announces for it; `what` names it when it is corrupt. */
export async function verifiedPart(
  url: string,
  buffer: ArrayBuffer,
  bytes: number,
  sha256: string,
  what: string,
) {
  const [run] = await verifiedRun([{ url, bytes, sha256, offset: 0 }], buffer)
  if (!run.bytes) throw run.refused ?? new EngineError('INVALID_CACHE', what, { url })
  return run.bytes
}
