import '../../../wasm/sdkWasm.fixture.ts'
import type { TestContext } from 'node:test'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { createPageCache } from '../../../geometry/streaming/pageCache.ts'
import { decodingImages } from '../../../scene/host/prepared/decodedImages.fixture.ts'
import { loadModel } from './loadedModel.ts'

const repository = new URL('../../../../../../', import.meta.url)

/** The files of the repository served from disk for the test `t` — JSON as JSON —, its images
 *  decoded to stand-ins, and a page location for the addresses read against it; the addresses
 *  asked, in order. */
export function servedFromDisk(t: TestContext) {
  const asked: string[] = []
  const browserFetch = globalThis.fetch
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : String(input)
    if (url.startsWith('blob:')) return browserFetch(input)
    asked.push(url)
    const type = url.endsWith('.json') ? 'application/json' : 'application/octet-stream'
    return new Response(await readFile(fileURLToPath(url)), { headers: { 'content-type': type } })
  })
  decodingImages(t)
  const prior = Object.getOwnPropertyDescriptor(globalThis, 'location')
  Object.defineProperty(globalThis, 'location', { value: repository, configurable: true })
  t.after(() => {
    if (prior) Object.defineProperty(globalThis, 'location', prior)
    else Reflect.deleteProperty(globalThis, 'location')
  })
  return asked
}

/** The address of the full compile's manifest of the repository's test scene `scene`. */
export const compiledManifest = (scene: string) =>
  new URL(`tests/fixtures/scenes/${scene}/cache/native/full/manifest.json`, repository).href

/** The full compile of the repository's test scene `scene` (`tests/fixtures/scenes/<scene>`,
 *  which the unit run compiles first, `scripts/native/scene-caches.ts`), read as a world reads a
 *  model (`loadModel`): its manifest, tables, binary, lights and partition from disk. */
export function compiledModel(t: TestContext, scene: string) {
  servedFromDisk(t)
  return loadModel(compiledManifest(scene), { pageCache: createPageCache() })
}
