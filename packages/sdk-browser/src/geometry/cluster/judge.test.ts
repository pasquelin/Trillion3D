// THE ONE JUDGEMENT OF A FAILED REQUEST (`link.judge`), a read's and an import's: its address's
// probe and its origin's sent together, the address heard out for a read, the first answer enough
// for an import, and a judgement decided leaving no probe request open behind it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { link } from './connectivity.ts'
import { checked } from './checked.ts'
import { outcome, platform, server, violation } from './checked.fixture.ts'
import { forgetPolicy } from './policyRefusals.ts'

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

test('reads of an origin an import closed go again once the network is back, though the policy lets no probe of the chunk nor the root', async (t) => {
  // `script-src https://split.example/dist/`, `connect-src https://split.example/data/`.
  forgetPolicy()
  const { fire } = platform(t)
  const { run, fetched } = server(t, ['network'], 0)
  const up = { now: false }
  fetched.mock.mockImplementation(async (asked: string, init: RequestInit = {}) => {
    const allowed = new URL(String(asked)).pathname.startsWith('/data/')
    if (!allowed && init.cache === 'no-store') setTimeout(() => fire(violation(String(asked))), 0)
    if (!allowed || !up.now) throw new TypeError('Failed to fetch')
    return new Response(new Uint8Array([1]))
  })
  const origin = 'https://split.example'
  await link.judge(origin, `${origin}/dist/trillion3d-skyCode-X.js`, undefined, true)
  const read = outcome(checked(`${origin}/data/a.bin`))
  await run(20_000)
  assert.equal(read.done, false, 'the network down: it waits')
  up.now = true
  await run(30_000, () => read.done)
  assert.equal(read.value?.ok, true, 'it went again once the network was back')
})

test(
  'a read’s address whose probe hangs while its origin answers is judged a block within seconds, never after the probe’s whole wait',
  { timeout: 10_000 },
  async (t) => {
    const url = 'https://dropped-address.example/data/a.bin'
    t.mock.method(globalThis, 'fetch', (asked: string, init: RequestInit = {}) =>
      String(asked).startsWith(url)
        ? new Promise((_, reject) =>
            init.signal?.addEventListener('abort', () => reject(new TypeError('Failed to fetch'))),
          )
        : Promise.resolve(new Response(null)),
    )
    const began = performance.now()
    assert.equal(await link.judge('https://dropped-address.example', url), 'origin')
    assert.ok(performance.now() - began < 5_000)
  },
)
