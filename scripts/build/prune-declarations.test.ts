import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pruneDeclarations } from './prune-declarations.ts'

/** A package at a new folder: its manifest's type entries, and `files` (path: text). */
function packageWith(files: Record<string, string>) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 't3d-declarations-')))
  const manifest = {
    name: 'p',
    type: 'module',
    types: './dist/sdk/index.d.ts',
    exports: {
      '.': {
        browser: { types: './dist/sdk/browser.d.ts', import: './dist/sdk/browser.js' },
        node: { types: './dist/sdk/node.d.mts', import: './dist/sdk/node.mjs' },
        default: './dist/sdk/index.js',
      },
      './package.json': './package.json',
    },
  }
  writeFileSync(join(root, 'package.json'), JSON.stringify(manifest))
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}

// Behaviour: the package keeps the declarations its type entries reach — by a re-export, an import,
// an inline `import()` type, from every condition — and drops those no entry reaches, which no
// application can name: the package's exports close every other path. No module is touched.
test('the declarations no type entry reaches leave dist, the reached ones and the modules stay', () => {
  const root = packageWith({
    'dist/sdk/index.d.ts': "export * from '../core/a.js';\n",
    'dist/sdk/browser.d.ts': "export { b } from '../core/b.js';\n",
    'dist/sdk/node.d.mts': "export type N = import('../node/n.mjs').N;\n",
    'dist/core/a.d.ts': "import type { C } from './c.js';\nexport declare const a: C;\n",
    'dist/core/b.d.ts': 'export declare const b: number;\n',
    'dist/core/c.d.ts': "export type C = import('./deep/d.js').D;\n",
    'dist/core/deep/d.d.ts': 'export type D = string;\n',
    'dist/node/n.d.mts': 'export type N = 1;\n',
    'dist/core/internal.d.ts': 'export declare const hidden: number;\n',
    'dist/core/internal.js': 'export const hidden = 1;\n',
    'dist/node/tool.d.mts': 'export {};\n',
  })
  try {
    const removed = pruneDeclarations(root)
    assert.deepEqual(removed.sort(), ['dist/core/internal.d.ts', 'dist/node/tool.d.mts'])
    for (const kept of [
      'dist/sdk/index.d.ts',
      'dist/sdk/browser.d.ts',
      'dist/sdk/node.d.mts',
      'dist/core/a.d.ts',
      'dist/core/b.d.ts',
      'dist/core/c.d.ts',
      'dist/core/deep/d.d.ts',
      'dist/node/n.d.mts',
      'dist/core/internal.js',
    ])
      assert.ok(existsSync(join(root, kept)), kept)
    for (const gone of removed) assert.ok(!existsSync(join(root, gone)), gone)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

// Behaviour: a type entry the manifest names but the build did not write stops the build: pruning
// from a missing root would drop every declaration it reaches.
test('a missing type entry stops the pruning before anything is removed', () => {
  const root = packageWith({
    'dist/sdk/index.d.ts': "export * from '../core/a.js';\n",
    'dist/core/a.d.ts': 'export declare const a: number;\n',
  })
  try {
    assert.throws(
      () => pruneDeclarations(root),
      /dist\/sdk\/browser\.d\.ts.*dist\/sdk\/node\.d\.mts/,
    )
    assert.ok(existsSync(join(root, 'dist/core/a.d.ts')))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

// Behaviour: a declaration the entries reach that names one the build did not write stops the
// pruning before anything is removed: an application would meet a type that resolves to nothing.
test('a reached declaration naming a missing one stops the pruning', () => {
  const root = packageWith({
    'dist/sdk/index.d.ts': "export * from '../core/a.js';\n",
    'dist/sdk/browser.d.ts': "export type B = import('../core/gone.js').B;\n",
    'dist/sdk/node.d.mts': 'export {};\n',
    'dist/core/a.d.ts': 'export declare const a: number;\n',
    'dist/core/internal.d.ts': 'export {};\n',
  })
  try {
    assert.throws(
      () => pruneDeclarations(root),
      /dist\/sdk\/browser\.d\.ts names \.\.\/core\/gone\.js/,
    )
    assert.ok(existsSync(join(root, 'dist/core/internal.d.ts')))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
