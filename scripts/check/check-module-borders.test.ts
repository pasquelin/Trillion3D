import test from 'node:test'
import assert from 'node:assert/strict'
import { moduleBorders } from './check-module-borders.ts'

const BROWSER = 'packages/sdk-browser/src/physics/'
const CORE = 'packages/sdk-core/src/physics/'
const FAMILIES = 'packages/sdk-browser/src/session/host/families.ts'
const PHYSICS = [{ name: 'physics', folders: [BROWSER, CORE], held: true }]

/** The module's own files, which the importers below name: its two doors and two inside files. */
const INSIDE: [string, string][] = [
  [`${BROWSER}index.ts`, 'export const door = 1\n'],
  [`${CORE}index.ts`, 'export const coreDoor = 1\n'],
  [`${BROWSER}session/session.ts`, 'export const session = 1\n'],
  [`${CORE}options.ts`, 'export type Options = { gravity: number }\nexport const SIZE = 4\n'],
]

/** The border of the physics module read from `importers` beside its own files, the code's
 *  loaders those of the tree: the code families and the workers' entries. */
const borderOf = (importers: Record<string, string>) =>
  moduleBorders(new Map([...INSIDE, ...Object.entries(importers)]), PHYSICS)[0]

const crossingsOf = (importers: Record<string, string>) =>
  borderOf(importers).crossings.map(
    ({ importer, line, imported }) => `${importer}:${line} ${imported}`,
  )

// Behaviour: outside, a file imports the module's light door, and nothing else of it statically.
test('a static import of an inside file from outside is refused, its index.ts is accepted', () => {
  const importers = {
    'packages/sdk-browser/src/index.ts': "export { door } from './physics/index.ts'\n",
    'tests/world/folder.ts': "import { door } from '../../packages/sdk-browser/src/physics'\n",
    'packages/sdk-core/src/world/core.ts': "\nimport { SIZE } from '../physics/options.ts'\n",
    'packages/sdk-core/src/world/again.ts': "export { SIZE } from '../physics/options.ts'\n",
  }
  assert.deepEqual(crossingsOf(importers), [
    `packages/sdk-core/src/world/core.ts:2 ${CORE}options.ts`,
    `packages/sdk-core/src/world/again.ts:1 ${CORE}options.ts`,
  ])
  const { importers: outside, reached } = borderOf(importers)
  assert.deepEqual([outside, reached], [4, 2])
})

// Behaviour: a type compiles against the inside as a value does, and crosses as one.
test('a type-only crossing is refused, in each of its forms', () => {
  assert.deepEqual(
    crossingsOf({
      'packages/sdk-core/src/world/a.ts': "import type { Options } from '../physics/options.ts'\n",
      'packages/sdk-core/src/world/b.ts': "import { type Options } from '../physics/options.ts'\n",
      'packages/sdk-core/src/world/c.ts': "export type { Options } from '../physics/options.ts'\n",
      'packages/sdk-core/src/world/d.ts':
        "export type O = import('../physics/options.ts').Options\n",
    }),
    ['a', 'b', 'c', 'd'].map(
      (name) => `packages/sdk-core/src/world/${name}.ts:1 ${CORE}options.ts`,
    ),
  )
})

// Behaviour: every way a file names a module crosses as an import does — a side-effect import, a
// whole re-export, `import x = require(…)`, a reference path —, and a file beside it loads code.
test('every other way of naming an inside file crosses as an import does', () => {
  const options = `${CORE}options.ts`
  assert.deepEqual(
    crossingsOf({
      'packages/sdk-core/src/world/a.ts': "import '../physics/options.ts'\n",
      'packages/sdk-core/src/world/b.ts': "export * from '../physics/options.ts'\n",
      'packages/sdk-core/src/world/c.ts': "import o = require('../physics/options.ts')\n",
      'packages/sdk-core/src/world/d.ts': '/// <reference path="../physics/options.ts" />\n',
      'packages/sdk-core/src/world/e.ts':
        "export const url = new URL('../physics/options.ts', import.meta.url)\n",
    }),
    ['a', 'b', 'c', 'd', 'e'].map((name) => `packages/sdk-core/src/world/${name}.ts:1 ${options}`),
  )
})

// Behaviour: a test or a fixture outside reaches the inside through the door, like any file.
test('a test outside the folders is held to the border', () => {
  assert.deepEqual(
    crossingsOf({
      'tests/integration/physics.test.ts':
        "import { SIZE } from '../../packages/sdk-core/src/physics/options.ts'\n",
      'tests/integration/physics.fixture.ts':
        "import { coreDoor } from '../../packages/sdk-core/src/physics/index.ts'\n",
    }),
    [`tests/integration/physics.test.ts:1 ${CORE}options.ts`],
  )
})

// Behaviour: inside, the module's files import each other freely, across its two folders too.
test('an inside-to-inside import is accepted', () => {
  assert.deepEqual(
    crossingsOf({
      [`${BROWSER}worldPhysics.ts`]:
        "import { session } from './session/session.ts'\n" +
        "import type { Options } from '../../../sdk-core/src/physics/options.ts'\n" +
        "export const load = () => import('./session/session.ts')\n",
    }),
    [],
  )
})

// Behaviour: only the code families and the workers' entries load the module's code on demand.
test('a dynamic import from the code families is accepted, from elsewhere refused', () => {
  const lazy = "export const physics = () => import('../../physics/session/session.ts')\n"
  // A worker's entry (`WORKERS`).
  const worker = 'packages/sdk-browser/src/geometry/work/pageWorker.ts'
  const other = 'packages/sdk-browser/src/session/host/other.ts'
  assert.deepEqual(crossingsOf({ [FAMILIES]: lazy, [worker]: lazy, [other]: lazy }), [
    `${other}:1 ${BROWSER}session/session.ts`,
  ])
  // A file beside a worker's entry, `new URL(…, import.meta.url)`, is loaded by it: from elsewhere,
  // it crosses.
  const beside = "export const url = new URL('../../physics/session/session.ts', import.meta.url)\n"
  assert.deepEqual(crossingsOf({ [worker]: beside, [other]: beside }), [
    `${other}:1 ${BROWSER}session/session.ts`,
  ])
  // A static import of the session from the code families is no dynamic one: it crosses.
  const bound = { [FAMILIES]: "import { session } from '../../physics/session/session.ts'\n" }
  assert.deepEqual(crossingsOf(bound), [`${FAMILIES}:1 ${BROWSER}session/session.ts`])
})

// Behaviour: a module's own file never goes through its door, which would close a ring through
// it; its own test, imported by nothing, may test the door's declarations there.
test("a module's own file importing its index.ts is refused, its own test is accepted", () => {
  assert.deepEqual(
    crossingsOf({
      [`${BROWSER}worldPhysics.ts`]: "import { door } from './index.ts'\n",
      [`${BROWSER}session/sessionHost.ts`]:
        "import { coreDoor } from '../../../../sdk-core/src/physics/index.ts'\n",
      [`${BROWSER}door.test.ts`]: "import { door } from './index.ts'\n",
    }),
    [
      `${BROWSER}worldPhysics.ts:1 ${BROWSER}index.ts`,
      `${BROWSER}session/sessionHost.ts:1 ${CORE}index.ts`,
    ],
  )
  // An inside file importing its door is no file outside: it counts in neither.
  const { importers, reached } = borderOf({ [`${BROWSER}a.ts`]: "import './index.ts'\n" })
  assert.deepEqual([importers, reached], [0, 0])
})

// Behaviour: a door is a file of a door's name at the root of a module's folder or of one of its
// direct sub-folders — a part, with doors of its own —, never deeper.
test('a door stands at a folder’s root or a part’s, and a door’s name deeper is no door', () => {
  assert.deepEqual(
    crossingsOf({
      [`${BROWSER}engine.ts`]: 'export const engine = 1\n',
      [`${CORE}soft/engine.ts`]: 'export const soft = 1\n',
      [`${CORE}soft/cloth/engine.ts`]: 'export const cloth = 1\n',
      'packages/sdk-browser/src/world/a.ts': "import { engine } from '../physics/engine.ts'\n",
      'packages/sdk-core/src/world/b.ts': "import { soft } from '../physics/soft/engine.ts'\n",
      'packages/sdk-core/src/world/c.ts':
        "import { cloth } from '../physics/soft/cloth/engine.ts'\n",
    }),
    [`packages/sdk-core/src/world/c.ts:1 ${CORE}soft/cloth/engine.ts`],
  )
})

// Behaviour: the kit is test code, which only tests, fixtures and the tools read.
test('the kit is imported by tests, fixtures, benches, scripts and tests’ tools alone', () => {
  const fromRoot = "import { kit } from '../packages/sdk-core/src/physics/kit.fixture.ts'\n"
  const fromWorld = "import { kit } from '../physics/kit.fixture.ts'\n"
  assert.deepEqual(
    crossingsOf({
      [`${CORE}kit.fixture.ts`]: 'export const kit = 1\n',
      'bench/a.ts': fromRoot,
      'scripts/b.ts': fromRoot,
      'tests/c.ts': fromRoot,
      'packages/sdk-core/src/world/d.test.ts': fromWorld,
      'packages/sdk-core/src/world/e.fixture.ts': fromWorld,
      'packages/sdk-core/src/world/f.ts': fromWorld,
    }),
    [`packages/sdk-core/src/world/f.ts:1 ${CORE}kit.fixture.ts`],
  )
})

// Behaviour: index.ts is a page's face: the packages' public indexes publish it, the tests and the
// tools read it; engine source reads the module through its engine.ts doors, types included.
test('a module’s index.ts is read by the public indexes, the tests and the tools alone', () => {
  const publish = "export { coreDoor } from './physics/index.ts'\n"
  const read = "import { coreDoor } from '../physics/index.ts'\n"
  assert.deepEqual(
    crossingsOf({
      'packages/sdk-core/src/index.ts': publish,
      'packages/sdk-core/src/namedTypes.ts': publish,
      'packages/sdk-browser/src/index.ts': "export * from '../../sdk-core/src/physics/index.ts'\n",
      'packages/sdk-core/src/world/a.test.ts': read,
      'scripts/b.ts': "import { coreDoor } from '../packages/sdk-core/src/physics/index.ts'\n",
      'packages/sdk-core/src/world/c.ts': read,
      'packages/sdk-core/src/world/d.ts': "import type { coreDoor } from '../physics/index.ts'\n",
      'packages/sdk-core/src/llm/e.ts': read,
    }),
    [
      `packages/sdk-core/src/world/c.ts:1 ${CORE}index.ts`,
      `packages/sdk-core/src/world/d.ts:1 ${CORE}index.ts`,
      `packages/sdk-core/src/llm/e.ts:1 ${CORE}index.ts`,
    ],
  )
})

// Behaviour: a build generator writes product files: it reads a kit for its fixtures alone, and a
// product value through an engine.ts door, which the production gates read.
test('a build generator reads a kit for its fixtures alone', () => {
  const kitPath = '../../packages/sdk-core/src/physics/kit.fixture.ts'
  const kit = (names: string) => `import { ${names} } from '${kitPath}'\n`
  assert.deepEqual(
    crossingsOf({
      [`${CORE}kit.fixture.ts`]:
        "export { rig } from './rig.fixture.ts'\nexport { SIZE } from './options.ts'\n",
      [`${CORE}rig.fixture.ts`]: 'export const rig = 1\n',
      'scripts/build/a.ts': kit('rig'),
      'scripts/build/b.ts': kit('rig, SIZE'),
      'scripts/build/c.test.ts': kit('SIZE'),
      'scripts/check/d.ts': kit('SIZE'),
      'scripts/build/e.ts': `export { SIZE } from '${kitPath}'\n`,
      'scripts/build/f.ts': `export * from '${kitPath}'\n`,
    }),
    ['b', 'e', 'f'].map((name) => `scripts/build/${name}.ts:1 ${CORE}kit.fixture.ts`),
  )
})

// Behaviour: the LLM kit's door is for the LLM kit alone.
test('the llm door is imported by the LLM kit alone', () => {
  const llm = "import { schema } from '../physics/llm.ts'\n"
  assert.deepEqual(
    crossingsOf({
      [`${CORE}llm.ts`]: 'export const schema = 1\n',
      'packages/sdk-core/src/llm/a.ts': llm,
      'packages/sdk-core/src/world/b.ts': llm,
    }),
    [`packages/sdk-core/src/world/b.ts:1 ${CORE}llm.ts`],
  )
})

// Behaviour: the generated facade re-exports each public name from its declaring file, and is
// exempt; it counts as no importer either.
test('the generated facade is exempt', () => {
  const border = borderOf({
    'packages/sdk/browser/physics.ts':
      "export { SIZE } from '../../sdk-core/src/physics/options.ts'\n",
  })
  assert.deepEqual([border.crossings, border.importers], [[], 0])
})

// Behaviour: a `*Code.ts` file is code another family composes: a file the code families load
// imports it statically, no other file.
test('a module’s *Code.ts file is imported statically by a family’s own code alone', () => {
  const byName = "import { get } from '../physics/byNameCode.ts'\n"
  assert.deepEqual(
    crossingsOf({
      [FAMILIES]: "export const fields = () => import('../../api/fieldsCode.ts')\n",
      [`${BROWSER}byNameCode.ts`]: 'export const get = 1\n',
      'packages/sdk-browser/src/api/fieldsCode.ts': byName,
      'packages/sdk-browser/src/api/fieldsFamily.ts': byName,
    }),
    [`packages/sdk-browser/src/api/fieldsFamily.ts:1 ${BROWSER}byNameCode.ts`],
  )
})

// Behaviour: inside, no source goes through any door of its module, its kit's included.
test('a module’s own source importing its engine.ts or its kit is refused, its test is not', () => {
  assert.deepEqual(
    crossingsOf({
      [`${BROWSER}engine.ts`]: 'export const engine = 1\n',
      [`${CORE}kit.fixture.ts`]: 'export const kit = 1\n',
      [`${BROWSER}worldPhysics.ts`]: "import { engine } from './engine.ts'\n",
      [`${CORE}shape.ts`]: "import { kit } from './kit.fixture.ts'\n",
      [`${CORE}shape.test.ts`]: "import { kit } from './kit.fixture.ts'\n",
    }),
    [`${BROWSER}worldPhysics.ts:1 ${BROWSER}engine.ts`, `${CORE}shape.ts:1 ${CORE}kit.fixture.ts`],
  )
})

// Behaviour: index.ts and engine.ts stay light — no static value path through the module to its
// code: a file loaded on demand or a `*Code.ts` file. A type, a deferred load or the kit is no
// such path.
test('a light door reaching the module’s code by static values is refused', () => {
  assert.deepEqual(
    crossingsOf({
      [FAMILIES]: "export const physics = () => import('../../physics/session/session.ts')\n",
      [`${BROWSER}engine.ts`]:
        "export type { Kind } from './session/session.ts'\n" + "export { run } from './run.ts'\n",
      [`${BROWSER}run.ts`]:
        "import { session } from './session/session.ts'\nexport const run = 1\n",
      [`${BROWSER}kit.fixture.ts`]: "export { session } from './session/session.ts'\n",
      [`${CORE}index.ts`]: "export { size } from './sizeCode.ts'\n",
      [`${CORE}sizeCode.ts`]: 'export const size = 1\n',
      [`${CORE}engine.ts`]:
        "export type { Options } from './options.ts'\n" + "export { later } from './later.ts'\n",
      [`${CORE}later.ts`]: "export const later = () => import('./laterCode.ts')\n",
      [`${CORE}laterCode.ts`]: 'export const code = 1\n',
    }),
    // The core's index.ts stands before the browser's engine.ts among the files read.
    [`${CORE}index.ts:1 ${CORE}sizeCode.ts`, `${BROWSER}engine.ts:2 ${BROWSER}session/session.ts`],
  )
  // A worker's entry (`WORKERS`) is the module's code too.
  assert.deepEqual(
    crossingsOf({
      [`${BROWSER}physicsWorker.ts`]: 'export const worker = 1\n',
      [`${BROWSER}engine.ts`]: "export { worker } from './physicsWorker.ts'\n",
    }),
    [`${BROWSER}engine.ts:1 ${BROWSER}physicsWorker.ts`],
  )
})
