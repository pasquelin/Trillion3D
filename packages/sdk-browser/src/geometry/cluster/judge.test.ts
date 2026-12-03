// THE ONE JUDGEMENT OF A FAILED REQUEST (`link.judge`), a read's and an import's: its address's
// probe and its origin's sent together, the address heard out for a read, the first answer enough
// for an import, and a judgement decided leaving no probe request open behind it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { link } from './connectivity.ts'

test(
  'a read’s address that answers its probe late, after its origin, is judged by it: CORS or refused, never a block',
  { timeout: 10_000 },
  async (t) => {
    const url = 'https://slow-address.example/data/a.bin'
    t.mock.method(globalThis, 'fetch', (asked: string) =>
      String(asked).startsWith(url)
        ? new Promise((answer) => setTimeout(() => answer(new Response(null)), 1_500))
        : Promise.resolve(new Response(null)),
    )
    assert.equal(await link.judge('https://slow-address.example', url), 'address')
  },
)

test('a judgement decided lets go of the probe it no longer needs: no request left open behind it', async (t) => {
  const url = 'https://losing.example/dist/a.js'
  const held: AbortSignal[] = []
  t.mock.method(globalThis, 'fetch', (asked: string, init: RequestInit = {}) => {
    if (!String(asked).startsWith(url)) return Promise.resolve(new Response(null))
    held.push(init.signal!)
    return new Promise((_, reject) =>
      init.signal!.addEventListener('abort', () => reject(new TypeError('Failed to fetch'))),
    )
  })
  assert.equal(await link.judge('https://losing.example', url, undefined, true), 'origin')
  await new Promise(setImmediate)
  assert.deepEqual(
    held.map((signal) => signal.aborted),
    [true],
    'its address’s probe aborted',
  )
})
