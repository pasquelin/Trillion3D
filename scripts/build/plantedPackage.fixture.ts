// Files planted in a folder of their own for a test: a tree of them, and a package — its manifest and
// its files.
import type { TestContext } from 'node:test'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'

/** Writes `files` (path under `root`: content) under `root`, their folders made. */
export function writeTree(root: string, files: Record<string, string | Uint8Array>) {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), content)
  }
}

/** A new folder named from `prefix` holding `files` (path under the folder: content; none by
 *  default), removed after the test `t`: its real path. */
export function plantedTree(
  t: Pick<TestContext, 'after'>,
  prefix: string,
  files: Record<string, string | Uint8Array> = {},
) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), prefix)))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  writeTree(root, files)
  return root
}

/** The specifier of the planted module `to` from the module `from`, both under one root. */
export function moduleSpecifier(from: string, to: string) {
  const path = relative(dirname(from), to)
  return path.startsWith('.') ? path : `./${path}`
}

/** A new folder named from `prefix` holding `manifest` as its `package.json` and `files` (path
 *  under the folder: text), removed after the test `t`: its real path. */
export const plantedPackage = (
  t: Pick<TestContext, 'after'>,
  prefix: string,
  manifest: object,
  files: Record<string, string>,
) => plantedTree(t, prefix, { 'package.json': JSON.stringify(manifest), ...files })
