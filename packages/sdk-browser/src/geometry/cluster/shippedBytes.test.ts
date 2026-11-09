// A shipped file no image waits for leaves the network to those one does: the blue noise is fetched
// at a low priority; what a request carries besides (a Range) goes with it unchanged.
import test from 'node:test'
import assert from 'node:assert/strict'
import { checked } from './checked.ts'
import { BLUE_NOISE_BYTES, blueNoiseBytes } from '../../gpu/noise/blueNoiseSource.ts'

/** The requests `globalThis.fetch` was asked while `run` ran, each answered with `bytes`. */
async function requests(bytes: number, run: () => Promise<unknown>) {
  const asked: { url: string; init: RequestInit }[] = []
  const previous = globalThis.fetch
  globalThis.fetch = async (url, init = {}) => {
    asked.push({ url: String(url), init })
    return new Response(new Uint8Array(bytes), { status: 200 })
  }
  try {
    await run()
  } finally {
    globalThis.fetch = previous
  }
  return asked
}

test('the blue noise is fetched beside its module at a low priority', async () => {
  const asked = await requests(BLUE_NOISE_BYTES, () => blueNoiseBytes())
  assert.equal(asked.length, 1)
  assert.match(asked[0].url, /\/gpu\/noise\/blueNoise\.bin$/)
  assert.equal(asked[0].init.priority, 'low')
})

test("a request's headers go with it, and no priority is asked unless given", async () => {
  const asked = await requests(4, () =>
    checked('https://cdn.example/a.bin', undefined, 1, { headers: { Range: 'bytes=0-3' } }),
  )
  assert.equal(new Headers(asked[0].init.headers).get('range'), 'bytes=0-3')
  assert.equal(asked[0].init.priority, undefined)
})
