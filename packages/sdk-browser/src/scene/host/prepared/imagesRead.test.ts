import test from 'node:test'
import assert from 'node:assert/strict'
import type { TableDocument } from '../../../../../sdk-core/src/scene/core/tableDocuments.ts'
import { unmetered } from '../../../geometry/cluster/byteMeter.ts'
import { answering } from '../../../geometry/cluster/answers.fixture.ts'
import { preparedImages } from './images.ts'
import { decodingImages } from './decodedImages.fixture.ts'

/** A document of one image at `uri`, by default `a.png` beside it. */
const documentOf = (uri = 'a.png') =>
  ({
    images: [{ uri, view: null, mimeType: 'image/png' }],
    views: [],
  }) as unknown as TableDocument
/** The reader of the images of a document at `documentUrl` citing `uri`. */
const images = (uri?: string, documentUrl = 'https://cache.test/model/source.gltf') =>
  preparedImages({
    ...{
      document: documentOf(uri),
      documentUrl,
      binary: { range: () => Promise.reject(new Error('no binary')) },
    },
    ...{ skipped: new Set<number>(), signal: undefined, meter: unmetered },
    track: (_resource, read) => read,
  })

test('an image address outside the web and the document scheme is no image, never fetched', async (t) => {
  const asked = answering(t, 'passwd', [200])
  const logged = t.mock.method(console, 'error', () => {})
  assert.equal(await images('file:///etc/passwd')(0), null)
  assert.equal(asked.length, 0)
  assert.match(
    String(logged.mock.calls[0].arguments[2]),
    /scheme file: outside its document's folder is not read/,
  )
})

test('a document read from the disk reads no image outside its own folder', async (t) => {
  const asked = answering(t, 'id_rsa', [200])
  const logged = t.mock.method(console, 'error', () => {})
  assert.equal(
    await images('file:///etc/ssh/ssh_host_key', 'file:///scenes/model/source.gltf')(0),
    null,
  )
  assert.equal(await images('../other/a.png', 'file:///scenes/model/source.gltf')(0), null)
  assert.equal(asked.length, 0)
  assert.equal(logged.mock.calls.length, 2)
})

test('a document read from the disk reads its images beside it, on the disk', async (t) => {
  const asked = answering(t, 'a.png', [200], () => new Uint8Array([1, 2, 3]))
  decodingImages(t)
  assert.deepEqual(await images('a.png', 'file:///scenes/model/source.gltf')(0), {
    width: 1,
    height: 1,
    bytes: 3,
  })
  assert.equal(asked[0].url, 'file:///scenes/model/a.png')
})

test('an image the server refuses (404) is no image, logged by its address, asked once', async (t) => {
  const asked = answering(t, 'a.png', [404])
  decodingImages(t)
  const logged = t.mock.method(console, 'error', () => {})
  assert.equal(await images()(0), null)
  assert.equal(asked.length, 1)
  assert.match(String(logged.mock.calls[0].arguments[2]), /a\.png: HTTP 404/)
})

test('an image a busy server refuses once (503) is asked again and decoded', async (t) => {
  const asked = answering(t, 'a.png', [503, 200], () => new Uint8Array([1, 2, 3]))
  decodingImages(t)
  assert.deepEqual(await images()(0), { width: 1, height: 1, bytes: 3 })
  assert.equal(asked.length, 2)
})

test('an image whose address is cut off is no image, logged once, never read again: it would fail again', async (t) => {
  // An http image on an https page: the browser blocks it (mixed content), the address cut off.
  Object.defineProperty(globalThis, 'location', {
    configurable: true,
    value: { protocol: 'https:', origin: 'https://page', href: 'https://page/' },
  })
  t.after(() => Reflect.deleteProperty(globalThis, 'location'))
  const clock = { now: 0 }
  t.mock.method(performance, 'now', () => clock.now)
  const logged = t.mock.method(console, 'error', () => {})
  const read = images(undefined, 'http://cdn.example/model/source.gltf')
  assert.equal(await read(0), null)
  clock.now += 60_000 // past the longest wait of the HTTP loader
  assert.equal(await read(0), null)
  assert.equal(logged.mock.calls.length, 1, 'asked once')
  assert.match(String(logged.mock.calls[0].arguments[2]), /mixed content/)
})
