// The doors' rules (`module-doors.ts`): where a door stands, who may import each, the build
// generators' kit, the facade exempt and a family's `*Code.ts`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { BROWSER, CORE, FAMILIES, borderOf, crossingsOf } from './module-borders.fixture.ts'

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

// Behaviour: the build's door holds what the generators print: they alone read it, their tests too.
test('a module’s generators.ts is imported by the build’s generators alone', () => {
  const fromRoot = (depth: string) =>
    `import { printed } from '${depth}packages/sdk-core/src/physics/generators.ts'\n`
  const fromWorld = "import { printed } from '../physics/generators.ts'\n"
  assert.deepEqual(
    crossingsOf({
      [`${CORE}generators.ts`]: 'export const printed = 1\n',
      'scripts/build/a.ts': fromRoot('../../'),
      'scripts/build/b.test.ts': fromRoot('../../'),
      'scripts/check/c.ts': fromRoot('../../'),
      'bench/d.ts': fromRoot('../'),
      'packages/sdk-core/src/world/e.ts': fromWorld,
      'packages/sdk-core/src/world/f.test.ts': fromWorld,
    }),
    [
      'scripts/check/c.ts',
      'bench/d.ts',
      'packages/sdk-core/src/world/e.ts',
      'packages/sdk-core/src/world/f.test.ts',
    ].map((importer) => `${importer}:1 ${CORE}generators.ts`),
  )
})

// Behaviour: a build generator writes product files: it reads a kit for its fixtures alone, and a
// product value through the module's generators.ts, which the production gates read.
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
