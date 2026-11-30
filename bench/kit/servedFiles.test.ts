// A folder held in memory is answered under its address (`servedFiles.ts`): a file by its path with
// its type and its length, a file it lacks by a 404, a second folder under an address of its own,
// and every other read handed on to the `fetch` that stood before.
import test from 'node:test'
import assert from 'node:assert/strict'
import { serveFiles } from './servedFiles.ts'

const PAGE = 'https://page.example/examples/charts/far-district.html'
const bytesOf = (text: string) => new TextEncoder().encode(text)

// Mutant: the first folder's files answered under every served address, red on the second folder.
test('a served folder answers its files, a missing one by a 404, and other reads go on', async (t) => {
  const real = globalThis.fetch
  const passed: string[] = []
  globalThis.fetch = (input) => {
    passed.push(String(input))
    return Promise.resolve(new Response('passed on'))
  }
  t.after(() => (globalThis.fetch = real))

  const first = serveFiles(new Map([['native/full/manifest.json', bytesOf('{"a":1}')]]), PAGE)
  const second = serveFiles(new Map([['native/full/pages/0.bin', bytesOf('page')]]), PAGE)
  assert.match(first, /^https:\/\/page\.example\/examples\/charts\/.+\/$/, 'beside the page')
  assert.notEqual(first, second, 'a folder, an address')

  const manifest = await fetch(`${first}native/full/manifest.json?v=1`)
  assert.equal(manifest.status, 200)
  assert.equal(manifest.headers.get('content-type'), 'application/json')
  assert.equal(manifest.headers.get('content-length'), '7')
  assert.deepEqual(await manifest.json(), { a: 1 })

  const page = await fetch(new Request(`${second}native/full/pages/0.bin`))
  assert.equal(page.headers.get('content-type'), 'application/octet-stream')
  assert.equal(await page.text(), 'page')

  assert.equal((await fetch(`${second}native/full/manifest.json`)).status, 404, 'not the other’s')
  assert.deepEqual(passed, [], 'no served read went on')
  assert.equal(await (await fetch('https://page.example/runtime/engine.js')).text(), 'passed on')
  assert.deepEqual(passed, ['https://page.example/runtime/engine.js'])
})
