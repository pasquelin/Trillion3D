// What a Chrome proof's page imports, read without a browser: the page is a blank one whose import
// map is empty (`../server/staticServer.ts`), so a module it reaches by a static import that names
// a package or a Node builtin (`node:fs`) fails the whole import — Chrome says only "Failed to fetch
// dynamically imported module" for the page, never which module.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { build, type Metafile } from 'esbuild'
import { CHROME_SUFFIX, listProofFiles } from '../../../bench/dawn/proofs.ts'
import { REPOSITORY_ROOT, posixPath } from '../../../scripts/git/repository-files.ts'

/** A specifier the empty import map does not resolve: neither relative nor absolute. */
const BARE = /^[^./]/

/** The page modules the Chrome proofs open: `resolve(import.meta.dirname, '…')` in each. */
function chromePages() {
  return listProofFiles(CHROME_SUFFIX).flatMap((proof) => {
    const source = readFileSync(join(REPOSITORY_ROOT, proof), 'utf8')
    const pages = [...source.matchAll(/resolve\(import\.meta\.dirname, '([^']+)'\)/g)]
    assert.ok(pages.length > 0, `${proof} names its page otherwise: this check would skip it`)
    return pages.map((match) =>
      posixPath(relative(REPOSITORY_ROOT, resolve(REPOSITORY_ROOT, proof, '..', match[1]))),
    )
  })
}

/** The specifiers no file answers that `page` reaches by static imports alone, each with the
 *  module that names it. */
function unresolvedFrom(page: string, { inputs }: Metafile) {
  const found: string[] = []
  const seen = new Set<string>()
  const queue = [page]
  for (let module = queue.pop(); module !== undefined; module = queue.pop()) {
    if (seen.has(module)) continue
    seen.add(module)
    for (const { path, kind, external } of inputs[module]?.imports ?? []) {
      if (kind !== 'import-statement') continue
      if (!external) queue.push(path)
      // A relative import esbuild dropped — its names only types — is external too: no request.
      else if (BARE.test(path)) found.push(`${module} imports ${path}`)
    }
  }
  return found
}

test('no module a Chrome page imports statically names a package or a Node builtin', async () => {
  const pages = chromePages()
  assert.ok(pages.length > 0, 'no Chrome proof found')
  const { metafile } = await build({
    absWorkingDir: REPOSITORY_ROOT,
    entryPoints: pages,
    bundle: true,
    write: false,
    metafile: true,
    outdir: 'out',
    format: 'esm',
    platform: 'browser',
    logLevel: 'silent',
    supported: { 'import-attributes': true, 'top-level-await': true },
    plugins: [
      {
        name: 'bare-is-external',
        setup: ({ onResolve }) =>
          onResolve({ filter: BARE }, ({ path }) => ({ path, external: true })),
      },
    ],
  })
  for (const page of pages) assert.deepEqual(unresolvedFrom(page, metafile), [], page)
})
