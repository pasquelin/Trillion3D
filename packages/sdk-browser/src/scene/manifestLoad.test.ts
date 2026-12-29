// A manifest's refusal names the manifest that was refused, every check of a load alike (#1850).
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { TEXTURE_PREVIEW_VERSION } from '../../../sdk-core/src/contracts/writtenFormats.ts'
import { manifest } from '../../../../tests/fixtures/manifest/manifestBinary.ts'
import { pagedManifest } from '../../../../tests/fixtures/manifest/pagedManifest.ts'
import { pageLocation } from '../../../../tests/kit/pageLocation.ts'
import { loadClusterManifest } from './manifestLoad.ts'

const ORIGIN = 'http://localhost'
const FOLDER = `${ORIGIN}/cache/native/full`

/** Loads the cache of `m`, its root changed by `change` and its pointer by `pointed`, from a server
 *  that answers its files, each page short of a byte when `cut`. */
function load(t: TestContext, m: object, change: object = {}, pointed: object = {}, cut = false) {
  const whole = { ...manifest(), ...m }
  const { root, files } = pagedManifest(whole)
  const json = (value: object) => new TextEncoder().encode(JSON.stringify(value))
  const pointer = { status: 'ready', scope: whole.scope, url: 'key/clusters.json', ...pointed }
  const all = new Map<string, Uint8Array>([
    [`${FOLDER}/manifest.json`, json(pointer)],
    [`${FOLDER}/key/clusters.json`, json({ ...root, ...change })],
  ])
  for (const [name, bytes] of files)
    all.set(`${FOLDER}/key/${name}`, cut ? bytes.subarray(1) : bytes)
  // The page's own address, which a load resolves the manifest's against: none in Node.
  t.after(pageLocation({ href: `${ORIGIN}/` }))
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input)
    const bytes = all.get(url)
    if (!bytes) return new Response('missing', { status: 404 })
    const type = url.endsWith('.json') ? 'application/json' : 'application/octet-stream'
    return new Response(new Uint8Array(bytes), { headers: { 'Content-Type': type } })
  })
  return loadClusterManifest(`${FOLDER}/manifest.json`, 'full')
}

for (const [what, code, words, m, change] of [
  [
    'another error model',
    'STALE_CACHE',
    'Cache error model dag-group-qem-v1',
    { errorModel: 'dag-group-qem-v1' },
  ],
  [
    'other texture levels',
    'STALE_CACHE',
    `Cache texture levels are version ${TEXTURE_PREVIEW_VERSION - 1}`,
    { textures: { url: 'textures', version: TEXTURE_PREVIEW_VERSION - 1 } },
  ],
  ['no head page', 'INVALID_CACHE', 'a page slot is not', {}, { head: '' }],
] as const)
  test(`a cache of ${what} is refused naming its manifest's address`, async (t) => {
    await assert.rejects(load(t, m, change), (error: Error) => {
      assert.equal((error as Error & { code?: string }).code, code)
      assert.ok(error.message.startsWith(`${FOLDER}/key/clusters.json: ${words}`), error.message)
      return true
    })
  })

test("a pointer that says no status is refused naming the pointer's address", async (t) => {
  await assert.rejects(load(t, {}, {}, { status: undefined }), (error: Error) => {
    assert.ok(
      error.message.startsWith(`${FOLDER}/manifest.json: preparation pointer`),
      error.message,
    )
    return true
  })
})

test("a manifest page that is not what its root announced is refused naming the page's address", async (t) => {
  await assert.rejects(load(t, {}, {}, {}, true), (error: Error) => {
    assert.match(error.message, /^Corrupt cache object: \d+ bytes received/)
    assert.ok(error.message.includes(`${FOLDER}/key/`), error.message)
    return true
  })
})
