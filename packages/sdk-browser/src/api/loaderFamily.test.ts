// A picture read as a bitmap or as data keeps the numbers its file stores: decoded by the engine's
// one decoder, neither premultiplied nor colour-converted, as a baked level or a prepared scene
// image is, and never drawn through a canvas, which would premultiply it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { loader } from './loaderFamily.ts'

const RAW = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }

test('a bitmap and a data picture are the decoder’s own, with no canvas between, the data picture turned as a colour one', async (t) => {
  const asked: unknown[] = [],
    decoded: object[] = []
  const decode = async (_blob: Blob, options?: ImageBitmapOptions) => {
    asked.push(options)
    const bitmap = { width: 1, height: 1 }
    decoded.push(bitmap)
    return bitmap
  }
  const answer = async () => new Response(new Uint8Array([0]), { status: 200 })
  const scope = globalThis as Record<string, unknown>
  const stubs = { createImageBitmap: decode, OffscreenCanvas: undefined, fetch: answer }
  const kept = Object.fromEntries(Object.keys(stubs).map((name) => [name, scope[name]]))
  Object.assign(scope, stubs)
  t.after(() => Object.assign(scope, kept))
  assert.equal(await loader.imageBitmap('https://example.test/albedo.png'), decoded[0])
  const map = await loader.data('https://example.test/normal.png')
  assert.deepEqual(asked, [RAW, RAW])
  assert.equal(map.image, decoded[1], 'the bitmap itself, no pixels read back')
  assert.deepEqual([map.colorSpace, map.premultiplyAlpha], ['linear', false])
  // A data picture lies on the coordinates as the colour picture of the same file does: a normal
  // map loaded beside its colour map lines up with it.
  const colour = await loader.texture('https://example.test/albedo.png')
  assert.equal(map.flipY, colour.flipY, 'read turned alike')
  assert.equal(map.flipY, true, 'a page geometry runs its coordinates up')
})

test('every loader read takes an options object with a signal: its caller gets out of a read that waits', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response(new Uint8Array([0])))
  const stop = new AbortController()
  stop.abort(new Error('left'))
  const options = { signal: stop.signal }
  const reads = [
    loader.texture('https://example.test/a.png', options),
    loader.cubeTexture(['https://example.test/a.png'], options),
    loader.imageBitmap('https://example.test/a.png', options),
    loader.data('https://example.test/a.png', options),
    loader.file('https://example.test/a.json', 'json', options),
    loader.sound('https://example.test/a.ogg', options),
    loader.lightProfile('https://example.test/a.ies', options),
  ]
  for (const read of reads) await assert.rejects(read, /left/)
})

test('a signal given in the place of the options is refused by name, before any request: its words say to write { signal }', async (t) => {
  const fetched = t.mock.method(globalThis, 'fetch', async () => new Response(new Uint8Array([0])))
  const signal = new AbortController().signal as never
  const reads = [
    loader.texture('https://example.test/a.png', signal),
    loader.cubeTexture(['https://example.test/a.png'], signal),
    loader.imageBitmap('https://example.test/a.png', signal),
    loader.data('https://example.test/a.png', signal),
    loader.file('https://example.test/a.json', 'json', signal),
    loader.file('https://example.test/a.json', signal),
    loader.file('https://example.test/a.json', { signal: new AbortController().signal } as never),
    loader.sound('https://example.test/a.ogg', signal),
    loader.lightProfile('https://example.test/a.ies', signal),
    loader.lightProfile(new Uint8Array([0]), signal),
  ]
  for (const read of reads)
    await assert.rejects(read, { code: 'INVALID_OPTIONS', message: /write \{ signal \}/ })
  assert.equal(fetched.mock.callCount(), 0)
  const bytes = await loader.lightProfile(new Uint8Array([0]), signal).catch((error) => error)
  assert.deepEqual(bytes.details, {}, 'bytes have no address to state')
})

test('a loader handed to Array.map takes its index for nothing', async (t) => {
  const decode = async () => ({ width: 1, height: 1 })
  const scope = globalThis as Record<string, unknown>
  const kept = {
    createImageBitmap: scope.createImageBitmap,
    OffscreenCanvas: scope.OffscreenCanvas,
  }
  Object.assign(scope, { createImageBitmap: decode, OffscreenCanvas: undefined })
  t.after(() => Object.assign(scope, kept))
  t.mock.method(globalThis, 'fetch', async () => new Response('text'))
  const urls = ['https://example.test/a.png', 'https://example.test/b.png']
  // The idiom a page writes in JavaScript, where nothing types the index `Array.map` hands.
  const mapped = <T>(read: unknown) =>
    Promise.all(urls.map(read as (url: string, index: number, all: string[]) => Promise<T>))
  assert.equal((await mapped(loader.texture)).length, 2)
  assert.equal((await mapped(loader.imageBitmap)).length, 2)
  assert.deepEqual(await mapped(loader.file), ['text', 'text'])
})
