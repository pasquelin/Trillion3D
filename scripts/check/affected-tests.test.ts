import test from 'node:test'
import assert from 'node:assert/strict'
import { AGGREGATOR_IMPORTS, domainOf, reachesChanged, relatedTests } from './affected-tests.ts'
import { CHROME_PAGE_CHECK, chromePagesOf } from './chrome-pages.ts'

/** The tests a change selects, case by case: the files and their text, the file changed, the
 *  tests it runs (`relatedTests`). */
const SELECTIONS: [string, [string, string][], string, string[]][] = [
  [
    'selects tests through transitive imports and does not select unrelated suites',
    [
      ['packages/sdk-core/src/leaf.ts', 'export const leaf = 1;'],
      ['packages/sdk-core/src/index.ts', "export {leaf} from './leaf.ts';"],
      ['packages/sdk-core/src/leaf.test.ts', "import {leaf} from './index.ts';"],
      ['packages/sdk-browser/src/view.test.ts', "import {view} from './view.ts';"],
      ['packages/sdk-browser/src/view.ts', 'export const view = 2;'],
    ],
    'packages/sdk-core/src/leaf.ts',
    ['packages/sdk-core/src/leaf.test.ts'],
  ],
  [
    'includes a changed test even when it has no source imports',
    [
      [
        'tests/integration/public-contract.test.ts',
        "import test from 'node:test'; test('ok',()=>{});",
      ],
    ],
    'tests/integration/public-contract.test.ts',
    ['tests/integration/public-contract.test.ts'],
  ],
  [
    'selects a test when an imported source file was deleted',
    [['packages/sdk-core/src/index.test.ts', "import {old} from './old.ts';"]],
    'packages/sdk-core/src/old.ts',
    ['packages/sdk-core/src/index.test.ts'],
  ],
  [
    'a type-only import runs no code and selects nothing',
    [
      ['scripts/shape.ts', 'export interface Shape { size: number }\nexport const unit = 1;'],
      ['scripts/a.test.ts', "import type { Shape } from './shape.ts';"],
      ['scripts/b.test.ts', "import { type Shape } from './shape.ts';"],
      ['scripts/c.test.ts', "export type { Shape } from './shape.ts';"],
      ['scripts/d.test.ts', "const s: import('./shape.ts').Shape = { size: 1 };"],
      ['scripts/e.test.ts', "import { unit, type Shape } from './shape.ts';"],
    ],
    'scripts/shape.ts',
    ['scripts/e.test.ts'],
  ],
  [
    'a barrel that defines names from what it imports passes a change on to its importers',
    [
      [
        'packages/a/src/x/y/index.ts',
        "import { M } from './m.ts';\nexport const make = () => new M();",
      ],
      ['packages/a/src/x/y/m.ts', 'export class M {}'],
      ['packages/b/src/make.test.ts', "import { make } from '../../a/src/x/y/index.ts';"],
    ],
    'packages/a/src/x/y/m.ts',
    ['packages/b/src/make.test.ts'],
  ],
]

for (const [name, files, changed, selected] of SELECTIONS)
  test(name, () => assert.deepEqual(relatedTests(new Map(files), new Set([changed])), selected))

test('the public facade conservatively follows common, browser, and Node changes', () => {
  const files = new Map([
    ['tests/integration/public.test.ts', "import {api} from 'trillion3d';"],
    ['packages/sdk/index.ts', "export {api} from './common/api.ts';"],
    ['packages/sdk/browser.ts', "export {api} from './browser/api.ts';"],
    ['packages/sdk/node.mts', "export {api} from './node/api.mts';"],
    ['packages/sdk/common/api.ts', 'export const api = 1;'],
    ['packages/sdk/browser/api.ts', 'export const api = 1;'],
    ['packages/sdk/node/api.mts', 'export const api = 1;'],
  ])
  for (const changed of [
    'packages/sdk/common/api.ts',
    'packages/sdk/browser/api.ts',
    'packages/sdk/node/api.mts',
  ])
    assert.deepEqual(relatedTests(files, new Set([changed])), ['tests/integration/public.test.ts'])
})

test('a named import through a barrel reaches the file that defines the name, not its siblings', () => {
  const files = new Map([
    ['packages/sdk-core/src/index.ts', "export * from './light/index.ts';"],
    [
      'packages/sdk-core/src/light/index.ts',
      "export { sun } from './sun.ts';\nexport * from './lamp.ts';",
    ],
    ['packages/sdk-core/src/light/sun.ts', 'export const sun = 1;'],
    ['packages/sdk-core/src/light/lamp.ts', 'export function lamp() {}'],
    [
      'packages/sdk-browser/src/draw/sun.ts',
      "import { sun } from '../../../sdk-core/src/index.ts';\nexport const draw = sun;",
    ],
    ['packages/sdk-browser/src/draw/sun.test.ts', "import { draw } from './sun.ts';"],
    [
      'tests/integration/lamp.test.ts',
      "import { lamp } from '../../packages/sdk-core/src/index.ts';",
    ],
    [
      'tests/integration/all.test.ts',
      "import * as core from '../../packages/sdk-core/src/index.ts';",
    ],
  ])
  const select = (file: string): string[] => relatedTests(files, new Set([file]))
  assert.deepEqual(select('packages/sdk-core/src/light/sun.ts'), [
    'packages/sdk-browser/src/draw/sun.test.ts',
    'tests/integration/all.test.ts',
  ])
  assert.deepEqual(select('packages/sdk-core/src/light/lamp.ts'), [
    'tests/integration/all.test.ts',
    'tests/integration/lamp.test.ts',
  ])
  // The barrel itself: its direct importers, not what they import it for.
  assert.deepEqual(select('packages/sdk-core/src/index.ts'), [
    'packages/sdk-browser/src/draw/sun.test.ts',
    'tests/integration/all.test.ts',
    'tests/integration/lamp.test.ts',
  ])
})

test('a chain passes an aggregator only from a file it imports itself', () => {
  const parts = Array.from({ length: AGGREGATOR_IMPORTS }, (_, i) => `scripts/part${i}.ts`)
  const files = new Map<string, string>([
    ...parts.map((part): [string, string] => [part, 'export const x = 1;']),
    ['scripts/leaf.ts', 'export const leaf = 1;'],
    ['scripts/part0.ts', "import { leaf } from './leaf.ts';\nexport const x = leaf;"],
    [
      'scripts/renderer.ts',
      parts.map((part, i) => `import { x as x${i} } from './${part.slice(8)}';`).join('\n'),
    ],
    ['scripts/renderer.test.ts', "import './renderer.ts';"],
    ['scripts/part0.test.ts', "import { x } from './part0.ts';"],
  ])
  const select = (file: string): string[] => relatedTests(files, new Set([file]))
  assert.deepEqual(select('scripts/part0.ts'), [
    'scripts/part0.test.ts',
    'scripts/renderer.test.ts',
  ])
  assert.deepEqual(select('scripts/leaf.ts'), ['scripts/part0.test.ts'])
})

test('the tests of the domain folder of a changed file run, whatever they import', () => {
  const files = new Map([
    ['packages/sdk-browser/src/lighting/shadows/pass.ts', 'export const pass = 1;'],
    ['packages/sdk-browser/src/lighting/shadows/atlas/atlas.test.ts', ''],
    ['packages/sdk-browser/src/frame/backend/pages.test.ts', ''],
    ['packages/sdk-core/src/index.test.ts', ''],
  ])
  assert.deepEqual(
    domainOf('packages/sdk-browser/src/lighting/shadows/pass.ts'),
    'packages/sdk-browser/src/lighting/shadows/',
  )
  assert.equal(domainOf('packages/sdk-core/src/index.ts'), undefined)
  assert.deepEqual(
    relatedTests(files, new Set(['packages/sdk-browser/src/lighting/shadows/pass.ts'])),
    ['packages/sdk-browser/src/lighting/shadows/atlas/atlas.test.ts'],
  )
})

test('an entry reaches a change through every module it imports, a barrel included', () => {
  const files = new Map([
    ['scripts/build/print.ts', "import {leaf} from '../../packages/sdk-core/src/index.ts';"],
    ['packages/sdk-core/src/index.ts', "export {leaf} from './leaf.ts';"],
    ['packages/sdk-core/src/leaf.ts', "import {deep} from './deep.ts'; export const leaf = deep;"],
    ['packages/sdk-core/src/deep.ts', 'export const deep = 1;'],
    ['packages/sdk-core/src/apart.ts', 'export const apart = 2;'],
  ])
  const reaches = (file: string) => reachesChanged(files, new Set([file]), 'scripts/build/print.ts')
  assert.ok(reaches('packages/sdk-core/src/deep.ts'))
  assert.ok(reaches('scripts/build/print.ts'))
  assert.ok(!reaches('packages/sdk-core/src/apart.ts'))
})

test('a change a Chrome page reaches, or to its proof, selects the check of the pages’ imports', () => {
  const proof = 'tests/gpu/world/frame.chrome.ts'
  const files = new Map([
    [
      proof,
      "import { resolve } from 'node:path'; import { inChrome } from '../../kit/device/onChrome.ts';" +
        "import type { run } from './framePage.ts'; const PAGE = resolve(import.meta.dirname, 'framePage.ts');" +
        "const DATA = resolve(import.meta.dirname, 'data.json'); inChrome(PAGE, 'run');",
    ],
    [
      'tests/gpu/world/framePage.ts',
      "export const run = async () => (await import('./later.ts')).x",
    ],
    [
      'tests/gpu/world/later.ts',
      "import { leaf } from '../../../packages/sdk-core/src/x/leaf.ts'; export const x = leaf",
    ],
    ['packages/sdk-core/src/x/leaf.ts', 'export const leaf = 1'],
    ['packages/sdk-core/src/y/apart.ts', 'export const apart = 1'],
    ['tests/kit/device/onChrome.ts', 'export const inChrome = () => {}'],
    [CHROME_PAGE_CHECK, "import test from 'node:test'"],
  ])
  const chosen = (file: string) => relatedTests(files, new Set([file])).includes(CHROME_PAGE_CHECK)
  assert.equal(
    chosen('packages/sdk-core/src/x/leaf.ts'),
    true,
    'a module the page imports dynamically',
  )
  assert.equal(chosen('tests/gpu/world/framePage.ts'), true, 'the page')
  assert.equal(chosen(proof), true, 'the proof')
  assert.equal(chosen('packages/sdk-core/src/y/apart.ts'), false, 'a module no page reaches')
  assert.deepEqual(chromePagesOf(proof, files.get(proof)!), ['tests/gpu/world/framePage.ts'])
})

test('a module a Chrome page loads through a re-export no one reads selects the page check', () => {
  const files = new Map([
    [
      'tests/gpu/world/frame.chrome.ts',
      "import { resolve } from 'node:path'; import { inChrome } from '../../kit/device/onChrome.ts';" +
        "const PAGE = resolve(import.meta.dirname, 'framePage.ts'); inChrome(PAGE, 'run');",
    ],
    [
      'tests/gpu/world/framePage.ts',
      "import { world } from './world.ts'; export const run = world",
    ],
    ['tests/gpu/world/world.ts', "export { quiet } from './quiet.ts'; export const world = 1"],
    ['tests/gpu/world/quiet.ts', "export * from './starred.ts'; export { b } from './b.ts'"],
    ['tests/gpu/world/starred.ts', 'export const s = 1'],
    ['tests/gpu/world/b.ts', 'export const b = 1'],
    ['tests/kit/device/onChrome.ts', 'export const inChrome = () => {}'],
    [CHROME_PAGE_CHECK, "import test from 'node:test'"],
  ])
  for (const file of ['tests/gpu/world/b.ts', 'tests/gpu/world/starred.ts'])
    assert.ok(relatedTests(files, new Set([file])).includes(CHROME_PAGE_CHECK), file)
  files.set('tests/gpu/world/apart.ts', 'export const apart = 1')
  assert.ok(
    !relatedTests(files, new Set(['tests/gpu/world/apart.ts'])).includes(CHROME_PAGE_CHECK),
    'a module no page loads',
  )
  assert.ok(
    !reachesChanged(files, new Set(['tests/gpu/world/b.ts']), 'tests/gpu/world/framePage.ts'),
    'the tests keep stopping at a re-export no one reads',
  )
})
