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
    'packages/sdk-browser/src/world/door.ts': "import { door } from '../physics/index.ts'\n",
    'packages/sdk-browser/src/world/folder.ts': "import { door } from '../physics'\n",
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
