// A compiled folder held in memory (`heldFolders.ts`) is read by the engine's one HTTP loader
// (`checked`) as a server would serve it, `fetch` never asked: a file whole, a range by its bytes
// alone — through the page cache's ranged reads, as pages are —, a file the folder lacks by the
// loader's own refusal, two folders of the same paths each by its own bytes, and a folder let go
// answering nothing more.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { checked, optionalFile } from '../cluster/checked.ts'
import { createPageCache } from './pageCache.ts'
import { heldFolders } from './heldFolders.ts'

/** `fetch` refused for the test: any read that reaches the network fails it. */
function noFetch(t: TestContext) {
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL) => {
    throw new Error(`fetch asked for ${String(input)}`)
  })
}

const bytes = (...values: number[]) => Uint8Array.from(values)

/** A folder held for the test `t`, let go after it. */
function held(t: TestContext, files: [string, Uint8Array][]) {
  const base = heldFolders.hold(new Map(files))
  t.after(() => heldFolders.release(base))
  return base
}

test('a file of a folder held in memory is read whole by the loader, fetch untouched', async (t) => {
  noFetch(t)
  const base = held(t, [
    ['native/full/manifest.json', new TextEncoder().encode('{"status":"ready"}')],
    ['native/objects/a.bin', bytes(1, 2, 3, 4)],
  ])
  const manifest = await checked(`${base}native/full/manifest.json`)
  assert.equal(manifest.headers.get('content-type'), 'application/json')
  assert.deepEqual(await manifest.json(), { status: 'ready' })
  // Read where the manifest names it, by a path relative to its own.
  const beside = new URL('../objects/a.bin', `${base}native/full/manifest.json`).href
  assert.deepEqual(new Uint8Array(await (await checked(beside)).arrayBuffer()), bytes(1, 2, 3, 4))
})

test('a range of a held file answers that range alone, as the page cache reads pages', async (t) => {
  noFetch(t)
  const file = Uint8Array.from({ length: 64 }, (_, k) => k)
  const url = `${held(t, [['pages.bin', file]])}pages.bin`
  const answer = await checked(url, undefined, 1, { headers: { Range: 'bytes=10-13' } })
  assert.equal(answer.status, 206)
  assert.equal(answer.headers.get('content-range'), 'bytes 10-13/64')
  assert.deepEqual(new Uint8Array(await answer.arrayBuffer()), bytes(10, 11, 12, 13))
  const cache = createPageCache()
  const read = await cache.readRange(url, 40, 5)
  assert.deepEqual(new Uint8Array(read), bytes(40, 41, 42, 43, 44))
  await assert.rejects(checked(url, undefined, 1, { headers: { Range: 'bytes=64-70' } }), (error) =>
    refused(error, 416),
  )
})

/** Whether `error` is the loader's refusal (`RESOURCE_HTTP_ERROR`) of HTTP `status`. */
const refused = (error: unknown, status: number) =>
  error instanceof EngineError &&
  error.code === 'RESOURCE_HTTP_ERROR' &&
  error.details.status === status

test('a file a held folder lacks is the loader’s refusal, a 404 an optional file answers null', async (t) => {
  noFetch(t)
  const base = held(t, [['a.json', bytes(123, 125)]])
  await assert.rejects(checked(`${base}missing.bin`), (error) => refused(error, 404))
  assert.equal(await optionalFile(`${base}lights.json`), null)
})

test('two folders held at once answer each its own bytes for the same path', async (t) => {
  noFetch(t)
  const one = held(t, [['native/x.bin', bytes(1)]]),
    two = held(t, [['native/x.bin', bytes(2)]])
  assert.notEqual(one, two)
  const read = async (base: string) =>
    new Uint8Array(await (await checked(`${base}native/x.bin`)).arrayBuffer())
  assert.deepEqual(await read(one), bytes(1))
  assert.deepEqual(await read(two), bytes(2))
})

test('a folder let go keeps nothing and answers nothing more', async (t) => {
  noFetch(t)
  const before = heldFolders.size
  const base = heldFolders.hold(new Map([['a.bin', bytes(7)]]))
  assert.equal(heldFolders.size, before + 1)
  heldFolders.release(base)
  assert.equal(heldFolders.size, before, 'its bytes are no longer held')
  await assert.rejects(checked(`${base}a.bin`), (error) => refused(error, 404))
})

// Mutant: every path decoded first, red: `50%.png` throws, taken for the network's failure and
// asked again, and a name holding `%20` is never found.
test('a file is found by its name as the address writes it, else decoded; one that cannot be decoded is a 404', async (t) => {
  noFetch(t)
  const base = held(t, [
    ['50%.png', bytes(5)],
    ['a%20b.bin', bytes(6)],
    ['a c.bin', bytes(7)],
  ])
  const read = async (path: string) =>
    new Uint8Array(await (await checked(new URL(path, base).href, undefined, 1)).arrayBuffer())
  assert.deepEqual(await read('50%.png'), bytes(5), 'a literal %')
  assert.deepEqual(await read('a%20b.bin'), bytes(6), 'a name that holds %20')
  assert.deepEqual(await read('a c.bin'), bytes(7), 'a space the address escaped')
  await assert.rejects(checked(`${base}100%`, undefined, 1), (error) => refused(error, 404))
})

// A held folder answers every range by its bytes alone: the page cache never keeps a whole file
// under its address (`ranged.ts`, `keepFile`), which would outlive the folder let go.
test('ranges of a held file leave no whole file in the page cache', async (t) => {
  noFetch(t)
  const url = `${held(t, [['pages.bin', new Uint8Array(4096)]])}pages.bin`
  const cache = createPageCache()
  await cache.readRange(url, 0, 16)
  await cache.readRange(url, 1024, 16)
  assert.equal(cache.bytes, 0, 'nothing kept under the held address')
  assert.equal(cache.file(url), undefined)
})
