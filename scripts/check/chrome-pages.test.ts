import test from 'node:test'
import assert from 'node:assert/strict'
import type { Metafile } from 'esbuild'
import { chromePagesOf, unresolvedFrom } from './chrome-pages.ts'

type Import = Metafile['inputs'][string]['imports'][number]

/** A bundle's metafile whose modules import as `graph` says. */
const metafile = (graph: Record<string, Import[]>): Metafile => ({
  inputs: Object.fromEntries(
    Object.entries(graph).map(([file, imports]) => [file, { bytes: 0, imports }]),
  ),
  outputs: {},
})

test('a page is what inChrome is given, a TypeScript module beside the proof', () => {
  const proof = 'tests/gpu/a/b.chrome.ts'
  const source = `import { resolve } from 'node:path'
    const PAGE = resolve(import.meta.dirname, 'bPage.ts')
    const DATA = resolve(import.meta.dirname, 'table.ts')
    const STYLE = resolve(import.meta.dirname, 'look.css')
    await inChrome(PAGE, 'run')
    await inChrome(resolve(import.meta.dirname, '../c/cPage.ts'), 'run')
    await inChrome(STYLE, 'run')`
  assert.deepEqual(chromePagesOf(proof, source), ['tests/gpu/a/bPage.ts', 'tests/gpu/c/cPage.ts'])
})

/** Bundles of the page `page.ts`, each named, and the imports of it the page cannot resolve. */
const UNRESOLVED: [name: string, graph: Record<string, Import[]>, unresolved: string[]][] = [
  [
    'a module the engine imports dynamically is followed to its static imports',
    {
      'page.ts': [{ path: 'family.ts', kind: 'dynamic-import' }],
      'family.ts': [{ path: 'node:fs', kind: 'import-statement', external: true }],
    },
    ['family.ts imports node:fs'],
  ],
  [
    'a dynamic import of a builtin, and an import esbuild dropped, ask nothing of the page',
    {
      'page.ts': [
        { path: 'node:fs/promises', kind: 'dynamic-import', external: true },
        { path: './types.ts', kind: 'import-statement', external: true },
      ],
    },
    [],
  ],
]

for (const [name, graph, unresolved] of UNRESOLVED)
  test(name, () => assert.deepEqual(unresolvedFrom('page.ts', metafile(graph)), unresolved))

test('a page the bundle did not read is refused, never found clean', () => {
  assert.throws(() => unresolvedFrom('missing.ts', metafile({})), /missing\.ts/)
})
