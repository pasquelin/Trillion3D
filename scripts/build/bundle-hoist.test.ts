import test from 'node:test'
import assert from 'node:assert/strict'
import { basename, join } from 'node:path'
import type { Metafile } from 'esbuild'
import { plantedTree } from './plantedPackage.fixture.ts'
import { sharedBeside, staticClosure } from './bundle-hoist.ts'
import { BUNDLE_ENTRY, BUNDLE_PRELOAD, hostedBuild, preloadManifest } from './build-bundle.ts'

test('a module in a cycle with one that imports a refused module is refused too, whichever is met first', (t) => {
  // `a` imports `b` and `c`, `b` imports `a` back, and the host may not hold `c`: met first, `a`
  // is still under way when `b` reads it, and `b` must not keep that unfinished answer.
  const root = plantedTree(t, 't3d-cycle-', {
    'host.js': '',
    'member.js': '',
    'a.js': '',
    'b.js': '',
    'c.js': '',
  })
  const statically = (...paths: string[]) =>
    paths.map((path) => ({ path, kind: 'import-statement' as const }))
  const metafile = {
    inputs: {
      'a.js': { imports: statically('b.js', 'c.js') },
      'b.js': { imports: statically('a.js') },
      'c.js': { imports: [] },
    },
    outputs: {
      'out/host.js': { entryPoint: 'host.js', imports: [], inputs: { 'host.js': {} } },
      'out/member.js': {
        entryPoint: 'member.js',
        imports: statically('out/chunk.js'),
        inputs: { 'member.js': {} },
      },
      'out/chunk.js': { imports: [], inputs: { 'a.js': {}, 'b.js': {}, 'c.js': {} } },
    },
  } as unknown as Metafile
  const hoisted = sharedBeside(metafile, {
    root,
    host: join(root, 'host.js'),
    member: (entry) => entry === join(root, 'member.js'),
    may: (path) => !path.endsWith('c.js'),
  })
  assert.deepEqual(hoisted, [], '`b` imports `a`, which brings `c`: none of the three is hoisted')
})

test("a page preloads the build's entry and every file it imports statically, none it imports on demand", async (t) => {
  const root = plantedTree(t, 't3d-preload-', {
    'core.js': "import { a } from './a.js'; export const open = () => [a, import('./family.js')];",
    'a.js': 'export const a = 1;',
    'family.js': "import { a } from './a.js'; import { b } from './b.js'; export const f = a + b;",
    'b.js': 'export const b = 2;',
  })
  const options = {
    entryPoints: { core: 'core.js' },
    absWorkingDir: root,
    bundle: true,
    format: 'esm',
    splitting: true,
    chunkNames: 'chunk-[hash]',
    outdir: join(root, 'out'),
    logLevel: 'silent',
    metafile: true,
  } as const
  const { preload, result } = await hostedBuild(options, () => [], {
    host: join(root, 'family.js'),
    member: () => true,
  })
  const { outputs } = result.metafile
  const files = Object.keys(outputs).filter((file) => file.endsWith('.js'))
  const family = files.find((file) => outputs[file]!.entryPoint === 'family.js')!
  const shared = files.filter((file) => file !== family && !outputs[file]!.entryPoint)
  assert.equal(shared.length, 1, 'the module the entry shares with the family: one chunk')
  assert.deepEqual(
    preload,
    ['core.js', basename(shared[0]!)],
    'the family left out; each file by its path under the folder written',
  )
  assert.deepEqual(
    staticClosure(outputs, family),
    [family, shared[0]],
    "a family's own closure: the family and what it imports statically",
  )
  assert.ok(BUNDLE_PRELOAD.startsWith(BUNDLE_ENTRY), 'removed with the bundle (`cleanBundle`)')
  // A host that builds its own entry (the site's) names its list as the bundle names its own.
  assert.equal(
    BUNDLE_PRELOAD,
    preloadManifest(BUNDLE_ENTRY),
    'one name for the list, built or hosted',
  )
})
