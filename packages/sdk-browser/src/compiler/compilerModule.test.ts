// The browser compiler is a module, on by default: a world that says nothing compiles and fits as
// it always did, and holds none of it. Off, the one call that names a world's object — a ragdoll's
// fit on a root under its scene — is refused by name before anything is fetched, and again once the
// compiler's code has arrived; a root under no world's scene, or under one whose module runs, is
// fitted, and `prepareInBrowser` and `listNodesInBrowser`, which name no world, are refused by
// no world's switch.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { COMPILER_MODULE } from '../../../sdk-core/src/modules/compiler/descriptor.ts'
import { ENGINE_MODULES } from '../../../sdk-core/src/modules/table.ts'
import { Group } from '../../../sdk-core/src/world/object/object3d.ts'
import { ragdoll } from '../api/ragdollFamily.ts'
import { families } from '../session/host/families.ts'
import { listNodesInBrowser, prepareInBrowser } from './browserCompile.ts'
import { compilerForFit } from './fitGate.ts'
import { compilerWorld } from './kit.fixture.ts'

/** A model's sources a fit or a compilation is handed: never read, the compiler stood in for. */
const source = { files: new Map([['body.gltf', new Uint8Array(1)]]), main: 'body.gltf' }

/** What the stand-in compiler's fit answers: no ragdoll. */
const fitted = { ragdoll: null, files: new Map() }

/** The compiler's code as a stand-in answers it, by the calls the page's wrappers make. */
const code = {
  prepareInPage: async () => ({ compiled: true }),
  listNodesInPage: async () => ({ listed: true }),
  fitRagdollInPage: async () => fitted,
}

/** The loads of the ragdolls' family and of the compiler's, counted, each loading as ever. */
const familyLoads = (t: TestContext) => ({
  ragdoll: t.mock.method(families.ragdoll, 'load'),
  compiler: t.mock.method(families.browserCompiler, 'load'),
})

/** A node hanging two levels under `scene`. */
function under(scene: Group) {
  const holder = new Group(),
    root = new Group()
  scene.add(holder)
  holder.add(root)
  return root
}

test('the compiler is a module of the table, on by default, with no part', () => {
  const { name, enabledByDefault, requires, parts } = COMPILER_MODULE
  assert.deepEqual([name, enabledByDefault, requires, parts], ['compiler', true, [], []])
  assert.ok(ENGINE_MODULES.includes(COMPILER_MODULE), 'in the table')
  const { modules } = compilerWorld()
  assert.deepEqual(modules.state('compiler'), { enabled: true, by: 'default', parts: {} })
  const listed = modules.list().find((info) => info.name === 'compiler')
  assert.equal(listed?.state.enabled, true, "in the world's list, on")
})

test("off, a ragdoll's fit under its world's scene is refused by name before any family is asked", async (t) => {
  const { scene, modules } = compilerWorld()
  const root = under(scene)
  modules.set('compiler', false)
  const loads = familyLoads(t)
  await assert.rejects(ragdoll.refit(root, { source }), {
    code: 'MODULE_OFF',
    message: /^A ragdoll's fit asks the compiler module: .*world\.modules\.set\('compiler', true\)/,
  })
  await assert.rejects(ragdoll.fitPart(root, 0, { source }), { code: 'MODULE_OFF' })
  modules.editor.set('compiler', false)
  modules.set('compiler', true)
  await assert.rejects(
    ragdoll.refit(root, { source }),
    {
      code: 'MODULE_OFF',
      message: /switched it off for its project: it is switched on in the editor/,
    },
    "the editor's off, which the page's word does not switch on",
  )
  assert.deepEqual([loads.ragdoll.mock.callCount(), loads.compiler.mock.callCount()], [0, 0])
})

test("switched off while the compiler's code arrives, a fit is refused once it has arrived", async (t) => {
  const { scene, modules } = compilerWorld()
  const root = under(scene)
  let arrive = () => {}
  const late = () => new Promise((wake) => (arrive = () => wake(code)))
  const load = t.mock.method(families.browserCompiler, 'load', late as never)
  const asked = compilerForFit(root)
  modules.set('compiler', false)
  arrive()
  await assert.rejects(asked, { code: 'MODULE_OFF', message: /^A ragdoll's fit asks the compiler/ })
  assert.equal(load.mock.callCount(), 1, 'asked while it ran')
})

test("a root under no world's scene, or under one whose module runs, is fitted by the compiler", async (t) => {
  const off = compilerWorld()
  off.modules.set('compiler', false)
  const on = compilerWorld()
  const load = t.mock.method(families.browserCompiler, 'load', async () => code as never)
  for (const [root, what] of [
    [new Group(), 'a root of no world'],
    [under(on.scene), 'a root of a world that compiles'],
  ] as const) {
    const { fitRagdollInPage } = await compilerForFit(root)
    assert.equal(await fitRagdollInPage(source, {}, []), fitted, what)
  }
  assert.equal(load.mock.callCount(), 2)
})

test("prepareInBrowser and listNodesInBrowser name no world: no world's switch refuses them", async (t) => {
  const { modules } = compilerWorld()
  modules.set('compiler', false)
  modules.editor.set('compiler', false)
  const load = t.mock.method(families.browserCompiler, 'load', async () => code as never)
  const options = { resourceBaseUrl: '/assets/body/' }
  assert.deepEqual(await prepareInBrowser(source, options), { compiled: true })
  assert.deepEqual(await listNodesInBrowser(source), { listed: true })
  assert.equal(load.mock.callCount(), 2, 'the family asked by each')
})

test('a world that compiles nothing fetches nothing as its module stops and starts', (t) => {
  const loads = familyLoads(t)
  const { modules } = compilerWorld()
  for (const on of [false, true, false, true]) modules.set('compiler', on)
  modules.editor.set('compiler', false)
  modules.clear('compiler')
  modules.editor.clear('compiler')
  assert.equal(modules.state('compiler').enabled, true, 'back to its default')
  assert.deepEqual([loads.ragdoll.mock.callCount(), loads.compiler.mock.callCount()], [0, 0])
})
