// The engine's blue noise file, which the lit first image waits for (`lightInputsReady`), is fetched
// as a world asks to open, beside its scene's cuts, never first at its session's first frame entry
// (#1677); a host that cannot fetch it — Node, which hands the bytes itself — fetches nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { warmBlueNoise } from './runtimeParts.ts'
import { BLUE_NOISE_BYTES, loadedBlueNoiseBytes } from '../../gpu/noise/blueNoiseSource.ts'
import { until } from '../../geometry/streaming/eventually.fixture.ts'

test('a world asking to open fetches the blue noise file once, where the page fetches it; none in Node', async (t) => {
  const asked: string[] = []
  const fetched = t.mock.method(globalThis, 'fetch', async (url: string | URL) => {
    asked.push(String(url))
    return new Response(new Uint8Array(BLUE_NOISE_BYTES))
  })
  warmBlueNoise()
  await new Promise((done) => setTimeout(done, 0))
  assert.equal(fetched.mock.callCount(), 0, 'Node hands the bytes itself: nothing fetched')
  const page = globalThis as { document?: unknown }
  page.document = { baseURI: 'http://localhost/' }
  t.after(() => delete page.document)
  warmBlueNoise()
  warmBlueNoise()
  await until(() => loadedBlueNoiseBytes() !== undefined)
  assert.deepEqual(
    asked.map((url) => url.slice(url.lastIndexOf('/') + 1)),
    ['blueNoise.bin'],
    'one fetch, of the file beside the module',
  )
  assert.equal(loadedBlueNoiseBytes()!.length, BLUE_NOISE_BYTES)
})
