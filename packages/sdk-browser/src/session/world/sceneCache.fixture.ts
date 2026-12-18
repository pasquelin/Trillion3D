import { readdir, readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { CompiledInPage } from './scene.ts'

/** The compiled folder of the repository's test scene `scene` (`tests/fixtures/scenes/<scene>/cache/`,
 *  which the unit run compiles first, `scripts/native/scene-caches.ts`) as a page's compile hands
 *  it: each file's bytes by its path under the folder, the whole scope. */
export async function compiledInPage(scene: string): Promise<CompiledInPage> {
  const root = fileURLToPath(
    new URL(`../../../../../tests/fixtures/scenes/${scene}/cache/`, import.meta.url),
  )
  const files = new Map<string, Uint8Array>()
  for (const entry of await readdir(root, { recursive: true, withFileTypes: true }))
    if (entry.isFile()) {
      const path = join(entry.parentPath, entry.name)
      files.set(relative(root, path).split('\\').join('/'), new Uint8Array(await readFile(path)))
    }
  return { files, scope: 'full' }
}
