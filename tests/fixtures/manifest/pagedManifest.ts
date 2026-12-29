// A manifest laid out as the compiler pages it (`compiler/pages/manifest.rs`), in memory: the root
// `clusters.json` holds, and every page and column file under it by name.
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { sha256 } from '../../../packages/sdk-node/src/compiler/provenance.mts'
import type { ClusterManifest } from '../../../packages/sdk-core/src/contracts/geometry.ts'
import { MANIFEST_BINARY_VERSION } from '../../../packages/sdk-core/src/contracts/writtenFormats.ts'
import { BINARY } from './manifestBinary.ts'
import { encodeManifestBinary } from './manifestBinaryEncode.ts'

/** An empty slot of a root or an index page. */
export const EMPTY = '0'.repeat(168)

/** `manifest`'s root and files: a head page, one mesh page — one per primitive when `cut`, as the
 *  compiler cuts them under 128 KiB —, under an index page when `index`. */
export function pagedManifest(manifest: ClusterManifest, index = false, cut = false) {
  const files = new Map<string, Uint8Array<ArrayBuffer>>()
  const put = (bytes: Uint8Array<ArrayBuffer>, extension: string) => {
    const digest = sha256(bytes)
    const url = `manifest-page-${digest}.${extension}`
    files.set(url, bytes)
    return { sha256: digest, bytes: bytes.byteLength, url }
  }
  const slot = (body: object) => {
    const page = put(new TextEncoder().encode(JSON.stringify(body)), 'json')
    return `${page.sha256}${page.bytes.toString(16).padStart(8, '0')}${'0'.repeat(96)}`
  }
  const columns = (part: object) => {
    const { manifest: slim, binary } = encodeManifestBinary(part as ClusterManifest, BINARY)
    return {
      ...slim,
      version: MANIFEST_BINARY_VERSION,
      binary: { ...slim.binary, ...put(binary as Uint8Array<ArrayBuffer>, 'bin') },
    }
  }
  const { formatVersion, status, scope, primitives, ...top } = manifest
  const head = columns({ ...top, primitives: [] })
  const parts = cut ? primitives.map((primitive) => [primitive]) : [primitives]
  let meshes = parts.map((part) => slot(columns({ primitives: part })))
  if (index) meshes = [slot({ version: MANIFEST_BINARY_VERSION, pages: [...meshes, EMPTY] })]
  const pages = [...meshes, ...Array<string>(8 - meshes.length).fill(EMPTY)]
  return { root: { formatVersion, status, scope, head: slot(head), pages }, files }
}

/** Writes `m` paged into `dir`, its root as `file`. */
export async function writePagedManifest(dir: string, m: ClusterManifest, file = 'clusters.json') {
  const { root, files } = pagedManifest(m)
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, file), JSON.stringify(root))
  for (const [name, bytes] of files) await writeFile(join(dir, name), bytes)
}

/** Writes `m` as a compiled cache of its scope under `cache`, as the compiler lays one out: the
 *  pointer `native/<scope>/manifest.json`, the paged manifest in a key's folder beside it. */
export async function writeCompiledCache(cache: string, m: ClusterManifest) {
  const folder = join(cache, 'native', m.scope)
  await writePagedManifest(join(folder, 'key'), m)
  const { scope, formatVersion } = m
  const pointer = { status: 'ready', scope, formatVersion, url: 'key/clusters.json' }
  await writeFile(join(folder, 'manifest.json'), JSON.stringify(pointer))
}
