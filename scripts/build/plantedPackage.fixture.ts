// A package planted in a folder of its own for a build step's test: its manifest and its files.
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

/** A new folder named from `prefix` holding `manifest` as its `package.json` and `files` (path
 *  under the folder: text): its real path. */
export function plantedPackage(prefix: string, manifest: object, files: Record<string, string>) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), prefix)))
  writeFileSync(join(root, 'package.json'), JSON.stringify(manifest))
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}
