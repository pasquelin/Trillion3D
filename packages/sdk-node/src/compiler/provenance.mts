import { readFile, readdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { repositoryRoot } from './repository.mts'
import { SDK_VERSION } from '../../../sdk-core/src/contracts/base.ts'

/** The digest used by installed and build-time provenance, on text or raw bytes. */
export const sha256 = (bytes: string | Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex')
/** Public provenance boundary: consumers never read SDK implementation paths themselves. Hashes only — full source is not loaded into the snapshot. */
export async function getSdkProvenance() {
  const root = repositoryRoot(import.meta.url)
  const files: Record<string, { sha256: string }> = {}
  async function visit(relative: string) {
    for (const entry of (await readdir(new URL(relative, root), { withFileTypes: true })).sort(
      (a, b) => a.name.localeCompare(b.name),
    )) {
      const name = relative + entry.name
      if (entry.isDirectory()) await visit(name + '/')
      else if (/\.(js|mjs)$/.test(entry.name)) {
        const text = await readFile(new URL(name, root), 'utf8')
        files[name] = { sha256: sha256(text) }
      }
    }
  }
  await visit('dist/')
  return {
    sdkVersion: SDK_VERSION,
    scope: 'Installed JavaScript files; external compiler binary equality not established',
    files,
  }
}
