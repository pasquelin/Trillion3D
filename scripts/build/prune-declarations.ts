/**
 * A step of `pnpm run build`, after the declarations' extensions are rewritten: `tsc` writes a
 * declaration for every module, where an application reads only those its type entries reach —
 * the `types` the package's manifest names, top level and in every condition of its exports, which
 * close every other path. The rest leaves `dist/`: it weighed a third of the declarations and no
 * application could name it. The modules stay, every one.
 */
import { existsSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import ts from 'typescript'
import { REPOSITORY_ROOT, filesUnder, readJson, underFolder } from '../git/repository-files.ts'

const DECLARATION = /\.d\.[cm]?ts$/

/** Every declaration path the manifest names, as written: `types` and each `types` condition. */
function typeEntries(manifest: unknown): string[] {
  if (typeof manifest === 'string') return DECLARATION.test(manifest) ? [manifest] : []
  if (!manifest || typeof manifest !== 'object') return []
  return Object.values(manifest).flatMap(typeEntries)
}

/**
 * Removes from `<root>/dist` every declaration the type entries of `<root>/package.json` do not
 * reach, as TypeScript resolves them for an application (`NodeNext`); returns the removed paths
 * under `root`. Refuses, removing nothing, when an entry is missing.
 */
export function pruneDeclarations(root: string): string[] {
  const { types, exports } = readJson(join(root, 'package.json')) as Record<string, unknown>
  const entries = [...new Set(typeEntries([types, exports]))].map((entry) => resolve(root, entry))
  const missing = entries.filter((entry) => !existsSync(entry))
  if (missing.length > 0)
    throw new Error(
      `type entries missing: ${missing.map((entry) => underFolder(root, entry)).join(', ')}`,
    )
  const program = ts.createProgram(entries, {
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    noLib: true,
    types: [],
    noEmit: true,
  })
  const reached = new Set(program.getSourceFiles().map(({ fileName }) => resolve(fileName)))
  const dist = join(root, 'dist')
  const removed = filesUnder(dist).filter(
    (path) => DECLARATION.test(path) && !reached.has(resolve(path)),
  )
  for (const path of removed) rmSync(path)
  return removed.map((path) => underFolder(root, path))
}

if (import.meta.main) {
  const removed = pruneDeclarations(REPOSITORY_ROOT)
  process.stderr.write(`removed ${removed.length} declarations no type entry reaches\n`)
}
