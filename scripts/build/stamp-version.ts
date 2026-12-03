/**
 * A step of `pnpm run build`, after `tsc`: the engine reads its version in the package's manifest,
 * the one place a release writes it (`SDK_VERSION`, `sdk-core/src/contracts/base.ts`), which the
 * sources import. In `dist/`, each module that imports that manifest gets its version written in
 * instead, alone: the built tree then needs no file above `dist/` — a host serving `dist/` as its
 * root, the CDN bundle, an application's bundler — and carries nothing else of the manifest.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { REPOSITORY_ROOT, filesUnder, readJson, underFolder } from '../git/repository-files.ts'

/** A default import of a JSON module: `import <name> from '<path>' with { type: 'json' };`. */
const JSON_IMPORT = /^import (\w+) from (["'])([^"']+\.json)\2 with \{ type: (["'])json\4 \};$/gm

/** Writes the version of `<root>/package.json` into every module under `<root>/dist` that imports
 *  that manifest; returns their paths under `root`. Refuses a build where none does. */
export function stampVersion(root: string): string[] {
  const manifest = resolve(root, 'package.json')
  const { version } = readJson(manifest) as { version: string }
  const stamped = filesUnder(join(root, 'dist')).filter((path) => {
    if (!/\.m?js$/.test(path)) return false
    const source = readFileSync(path, 'utf8')
    const next = source.replace(JSON_IMPORT, (line, name: string, _quote, specifier: string) =>
      resolve(dirname(path), specifier) === manifest
        ? `const ${name} = ${JSON.stringify({ version })};`
        : line,
    )
    if (next === source) return false
    writeFileSync(path, next)
    return true
  })
  if (stamped.length === 0) throw new Error('no module reads package.json: no version to write')
  return stamped.map((path) => underFolder(root, path))
}

if (import.meta.main) {
  const stamped = stampVersion(REPOSITORY_ROOT)
  process.stderr.write(`wrote the package's version into ${stamped.join(', ')}\n`)
}
