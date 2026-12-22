import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import type { Metafile } from 'esbuild'
import { plantedTree } from './plantedPackage.fixture.ts'
import { sharedBeside } from './bundle-hoist.ts'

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
