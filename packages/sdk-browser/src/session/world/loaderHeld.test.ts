// A model compiled in the page (`prepareInBrowser`'s answer, its folder file by file) loads through
// `scene.load` from those bytes, `fetch` never asked (`worldModelLoader`, `heldFolders.ts`); its
// folder is held while a model of it stands and let go once the last is destroyed, once its load
// failed, or once the world's loader is disposed; two compilations never answer each other's
// reads. Oracle: the folders the held source keeps (`heldFolders.size`). The compile is the test
// scene `skinned-figure`'s (`tests/fixtures/scenes/skinned-figure/cache`, which the unit run
// compiles first, `scripts/native/scene-caches.ts`).
import '../../wasm/sdkWasm.fixture.ts'
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { headless } from '../../api/headlessFamily.ts'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { createPageCache } from '../../geometry/streaming/pageCache.ts'
import { heldFolders } from '../../geometry/streaming/heldFolders.ts'
import { decodingImages } from '../../scene/host/prepared/decodedImages.fixture.ts'
import { LoadedModel } from './models/loadedModel.ts'
import { worldModelLoader } from './loader.ts'
import { Scene, type CompiledInPage } from './scene.ts'

const repository = new URL('../../../../../', import.meta.url)

/** The compiled folder of test scene `scene`, file by file by its path from the folder's root, as
 *  `prepareInBrowser` hands it back. */
async function compiledInPage(scene: string): Promise<CompiledInPage> {
  const root = fileURLToPath(new URL(`tests/fixtures/scenes/${scene}/cache/`, repository))
  const files = new Map<string, Uint8Array>()
  for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue
    const path = join(entry.parentPath, entry.name)
    files.set(relative(root, path).split('\\').join('/'), new Uint8Array(await readFile(path)))
  }
  return { files, scope: 'full' }
}

/** A scene whose world reads with `fetch` refused for the test `t`: no read may leave the page. */
function sceneWithoutNetwork(t: TestContext) {
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL) => {
    throw new Error(`fetch asked for ${String(input)}`)
  })
  decodingImages(t)
  Object.defineProperty(globalThis, 'location', { value: repository, configurable: true })
  t.after(() => Reflect.deleteProperty(globalThis, 'location'))
  const loader = worldModelLoader(Promise.resolve(), undefined, createPageCache())
  t.after(() => loader.dispose())
  return { scene: new Scene(loader), loader, before: heldFolders.size }
}

// Mutant: the folder held by a `fetch` stood between the page and the network, red on the first.
test('a model compiled in the page loads through scene.load from its bytes, fetch never asked', async (t) => {
  const { scene, before } = sceneWithoutNetwork(t)
  const model = await scene.load(await compiledInPage('skinned-figure'))
  assert.ok(model instanceof LoadedModel)
  assert.equal(model.parent, scene, 'the scene holds it')
  assert.match(model.record.metadataUrl, /^held:\/\/\d+\/native\/full\//, 'read from its bytes')
  assert.equal(heldFolders.size, before + 1, 'its folder held while it stands')
})

// Mutants: the folder let go at the first destroy, red on the placement standing; never let go,
// red after the last; let go but still named by the loader, red on the load again.
test('its folder is held while a model of it stands, let go once the last is destroyed', async (t) => {
  const { scene, before } = sceneWithoutNetwork(t)
  const compiled = await compiledInPage('skinned-figure')
  const first = await scene.load(compiled)
  const second = await scene.load(compiled)
  assert.equal(second.record, first.record, 'a second load is another placement of it')
  assert.equal(heldFolders.size, before + 1, 'one folder for both')
  scene.remove(first)
  assert.equal(heldFolders.size, before + 1, 'removed, a model may be added back: its bytes stay')
  first.destroy()
  assert.equal(heldFolders.size, before + 1, 'a placement still stands')
  second.destroy()
  assert.equal(heldFolders.size, before, 'the last destroyed, nothing of it is held')
  const again = await scene.load(compiled)
  assert.notEqual(again.record, first.record, 'loaded again, it is read again from its bytes')
  assert.equal(heldFolders.size, before + 1)
})

// Mutant: the loader's folders kept past its world, red on the count.
test('a world disposed lets the folders of its models go', async (t) => {
  const { before } = sceneWithoutNetwork(t)
  const world = (await headless()).createWorld(null, { interactive: false })
  t.after(() => world.dispose())
  const model = await world.scene.load(await compiledInPage('skinned-figure'))
  assert.equal(model.parent, world.scene)
  assert.equal(heldFolders.size, before + 1, 'held while the world stands')
  world.dispose()
  assert.equal(heldFolders.size, before, 'nothing of it held once the world is disposed')
})

// Mutants: one folder answering every compilation's reads, red on the broken one loading; a failed
// load keeping its folder, red on the count.
test('two compilations read each its own folder; a file one lacks is refused by the loader’s code', async (t) => {
  const { scene, before } = sceneWithoutNetwork(t)
  const whole = await compiledInPage('skinned-figure')
  const broken = new Map(whole.files)
  broken.delete('native/full/manifest.json')
  const [loaded, refused] = await Promise.allSettled([
    scene.load(whole),
    scene.load({ files: broken, scope: 'full' }),
  ])
  assert.equal(loaded.status, 'fulfilled')
  assert.equal(refused.status, 'rejected')
  const error = (refused as PromiseRejectedResult).reason
  assert.ok(error instanceof EngineError, String(error))
  assert.equal(error.code, 'RESOURCE_HTTP_ERROR')
  assert.equal(error.details.status, 404)
  assert.equal(heldFolders.size, before + 1, 'the failed load holds nothing')
})
