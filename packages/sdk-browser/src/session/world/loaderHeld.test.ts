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

/** Whether `error` is the engine's refusal of code `code`. */
const refusedBy = (code: string) => (error: unknown) =>
  error instanceof EngineError && error.code === code

// Mutant: an address under `held://` loaded as any other, red on each path: a new page naming
// whatever it holds there, a saved scene read back once the model is gone, a second world reading
// the folder uncounted.
test('the engine’s own address of a model compiled in the page is never loaded by its address', async (t) => {
  const { scene, before } = sceneWithoutNetwork(t)
  // A new page: the address names the first compilation it holds, whatever model that is.
  const other = await scene.load(await compiledInPage('skinned-figure'))
  await assert.rejects(
    scene.load('held://1/native/full/manifest.json'),
    refusedBy('INVALID_OPTIONS'),
  )
  await assert.rejects(scene.load(new URL(other.record.manifestUrl)), refusedBy('INVALID_OPTIONS'))
  // A second world, handed the address of a model the first one stands.
  const second = new Scene(worldModelLoader(Promise.resolve(), undefined, createPageCache()))
  await assert.rejects(second.load(other.record.manifestUrl), refusedBy('INVALID_OPTIONS'))
  assert.equal(heldFolders.size, before + 1, 'nothing more held, nothing read uncounted')
})

// Mutant: the address written as any model's, red: read back in this page once the model is
// gone it is a 404, in another it names another model.
test('a scene holding a model compiled in the page is not saved, as a texture made by code is not', async (t) => {
  const { scene } = sceneWithoutNetwork(t)
  await scene.load(await compiledInPage('skinned-figure'))
  assert.throws(() => scene.toJSON(), refusedBy('SCENE_NOT_SAVABLE'))
})

// Mutants: anything not a string taken for a compilation, red on the `URL` (a folder of no files
// held) and on the number; the scope as asked, red on a second read of the same answer.
test('scene.load reads a URL as its string, refuses what is no compilation, and keeps the compilation’s scope', async (t) => {
  const { scene, before } = sceneWithoutNetwork(t)
  const compiled = await compiledInPage('skinned-figure')
  for (const wrong of [
    42,
    null,
    { files: {}, scope: 'full' },
    { files: compiled.files, scope: 'x' },
  ])
    await assert.rejects(scene.load(wrong as never), refusedBy('INVALID_OPTIONS'), String(wrong))
  assert.equal(heldFolders.size, before, 'none held for them')
  const first = await scene.load(compiled)
  const again = await scene.load(compiled, { scope: 'full' })
  assert.equal(again.record, first.record, 'its own scope asked: another placement, read once')
  await assert.rejects(scene.load(compiled, { scope: 'progressive' }), refusedBy('SCOPE_MISMATCH'))
  assert.equal(heldFolders.size, before + 1)
})

// Mutants: the model kept when the scene refuses it, red on the folder held; the message of a
// scene with no world for a loader that reads addresses alone, red on its words.
test('a model the scene cannot take is destroyed, and a loader of addresses alone says so', async (t) => {
  const { scene, before } = sceneWithoutNetwork(t)
  t.mock.method(scene, 'add', () => {
    throw new Error('refused')
  })
  await assert.rejects(scene.load(await compiledInPage('skinned-figure')), /refused/)
  assert.equal(heldFolders.size, before, 'the caller never had it: nothing of it held')
  const byAddress = new Scene(async () => {
    throw new Error('no read')
  })
  await assert.rejects(byAddress.load(await compiledInPage('skinned-figure')), {
    code: 'UNSUPPORTED_SCENE_UPDATE',
    message: /loads no model compiled in the page/,
  })
})
