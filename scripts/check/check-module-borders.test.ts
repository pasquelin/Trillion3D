import test from 'node:test'
import assert from 'node:assert/strict'
import { BROWSER, CORE, FAMILIES, borderOf, crossingsOf } from './module-borders.fixture.ts'
import { moduleBorders } from './check-module-borders.ts'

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

// Behaviour: a module's folders under `modules/` in both packages stand beside the table and the
// manager, which are none of its files: the table reads a descriptor through the module's engine.ts
// door and any other file there crosses as a file outside does; a part's code loads behind the
// families alone, its light door naming its types.
test('a module under modules/ is held apart from the table and the manager beside it', () => {
  const core = 'packages/sdk-core/src/modules/land/',
    browser = 'packages/sdk-browser/src/modules/land/'
  const files = new Map([
    [`${core}descriptor.ts`, 'export const LAND = 1\n'],
    [`${core}engine.ts`, "export { LAND } from './descriptor.ts'\n"],
    [`${browser}grass/grassCode.ts`, 'export type Grass = number\nexport const grow = 1\n'],
    [`${browser}grass/engine.ts`, "export type { Grass } from './grassCode.ts'\n"],
    ['packages/sdk-core/src/modules/table.ts', "import { LAND } from './land/engine.ts'\n"],
    ['packages/sdk-core/src/modules/manager.ts', "import { LAND } from './land/descriptor.ts'\n"],
    [FAMILIES, "export const grass = () => import('../../modules/land/grass/grassCode.ts')\n"],
    [
      'packages/sdk-browser/src/api/landFamily.ts',
      "import type { Grass } from '../modules/land/grass/engine.ts'\n" +
        "import { grow } from '../modules/land/grass/grassCode.ts'\n",
    ],
  ])
  const [land] = moduleBorders(files, [{ name: 'land', folders: [browser, core], held: true }])
  assert.deepEqual(
    land.crossings.map(({ importer, line, imported }) => `${importer}:${line} ${imported}`),
    [
      `packages/sdk-core/src/modules/manager.ts:1 ${core}descriptor.ts`,
      `packages/sdk-browser/src/api/landFamily.ts:2 ${browser}grass/grassCode.ts`,
    ],
  )
})
