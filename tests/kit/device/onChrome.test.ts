// What a Chrome proof's page imports, read without a browser: the page is a blank one whose import
// map is empty (`../server/staticServer.ts`), so a module it reaches by a static import that names
// a package or a Node builtin (`node:fs`) fails the whole import — Chrome says only "Failed to fetch
// dynamically imported module" for the page, never which module.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { build } from 'esbuild'
import { CHROME_SUFFIX, listProofFiles } from '../../../bench/dawn/proofs.ts'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'
import { BARE, chromePagesOf, unresolvedFrom } from '../../../scripts/check/chrome-pages.ts'

/** The page modules the Chrome proofs open (`chromePagesOf`): each proof opens one at least. */
function chromePages() {
  return listProofFiles(CHROME_SUFFIX).flatMap((proof) => {
    const pages = chromePagesOf(proof, readFileSync(join(REPOSITORY_ROOT, proof), 'utf8'))
    assert.ok(pages.length > 0, `${proof} names its page otherwise: this check would skip it`)
    return pages
  })
}

test('no module a Chrome page reaches names a package or a Node builtin in a static import', async () => {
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
