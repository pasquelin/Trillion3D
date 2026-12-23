// The heads of the HLOD cells in the transfer queue (`queueRanges.ts`): eight on their way at most,
// one request or many, the pages behind them read meanwhile, and a lane a failed read gives back.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createPageCache } from './pageCache.ts'
import { createPageStreamer } from './pageStreamer.ts'
import { until } from './eventually.fixture.ts'
import type { StreamPage } from './types.ts'

/** The most heads on their way at once (`queueRanges.ts`). */
const HEADS_IN_FLIGHT = 8

const BYTES = 16,
  SHA = createHash('sha256').update(new Uint8Array(BYTES)).digest('hex')

/** `count` heads of a binary, `gap` bytes between two, and as many pages of another. */
function pagesOf(count: number, gap: number) {
  const at = (file: string, k: number, head?: boolean): StreamPage => ({
    ...{ url: `${file}#${k}`, bytes: BYTES, sha256: SHA, head },
    range: { file, offset: k * (BYTES + gap) },
  })
  const ranks = Array.from({ length: count }, (_, k) => k)
  return {
    heads: ranks.map((k) => at('heads.bin', k, true)),
    pages: ranks.map((k) => at('pages.bin', k)),
  }
}

/** A streamer over `pages` whose requests wait: those asked, in order, each answered by `answer`; a
 *  first one answered already, before which an origin is asked no other. */
async function held(t: TestContext, pages: readonly StreamPage[]) {
  const asked: { file: string; reads: number; answer: (status?: number) => void }[] = []
  t.mock.method(globalThis, 'fetch', (url: string, init: RequestInit) => {
    const [from, to] = new Headers(init.headers).get('Range')!.match(/\d+/g)!.map(Number),
      bytes = to + 1 - from
    return new Promise<Response>((resolve) =>
      asked.push({
        ...{ file: String(url).split('/').at(-1)!, reads: bytes / BYTES },
        answer: (status = 206) =>
          resolve(new Response(status === 206 ? new Uint8Array(bytes) : null, { status })),
      }),
    )
  })
  const first = pagesOf(1, 0).pages.map((page) => ({ ...page, url: 'first' }))[0]
  const streamer = createPageStreamer([first, ...pages], 'http://world/', {
    cache: createPageCache(),
    numRetries: () => 0,
  })
  t.after(() => streamer.dispose())
  const read = (page: StreamPage, priority: number) =>
    streamer.readBytes(page.url, streamer.signal, priority).then(
      () => 'read',
      () => 'refused',
    )
  const opened = read(first, 0)
  await until(() => asked.length === 1)
  asked.shift()!.answer()
  await opened
  const headsAsked = () =>
    asked.reduce((sum, { file, reads }) => sum + (file === 'heads.bin' ? reads : 0), 0)
  return { asked, read, headsAsked }
}

for (const [what, gap] of [
  ['apart in the binary', 4],
  ['end to end', 0],
] as const)
  test(`heads ${what}: eight at most on their way, the pages behind them read meanwhile`, async (t) => {
    const { heads, pages } = pagesOf(20, gap),
      { asked, read, headsAsked } = await held(t, [...heads, ...pages])
    const reads = [...heads.map((page) => read(page, 0)), ...pages.map((page) => read(page, 1))]
    const pagesAsked = () =>
      asked.reduce((sum, { file, reads }) => sum + (file === 'pages.bin' ? reads : 0), 0)
    await until(() => pagesAsked() === pages.length)
    assert.equal(headsAsked(), HEADS_IN_FLIGHT)
    let answered = 0
    for (let done = 0; done < heads.length + pages.length;) {
      await until(() => asked.length > answered)
      done += asked[answered].reads
      asked[answered++].answer()
      const flying = asked
        .slice(answered)
        .reduce((sum, { file, reads }) => sum + (file === 'heads.bin' ? reads : 0), 0)
      assert.ok(flying <= HEADS_IN_FLIGHT, `${flying} heads on their way`)
    }
    assert.ok((await Promise.all(reads)).every((end) => end === 'read'))
  })

test('a head that fails gives its lane back', async (t) => {
  const { heads } = pagesOf(9, 4),
    { asked, read, headsAsked } = await held(t, heads)
  const reads = heads.map((page) => read(page, 0))
  await until(() => headsAsked() === HEADS_IN_FLIGHT)
  asked[0].answer(404)
  await until(() => headsAsked() === 9)
  for (const { answer } of asked.slice(1)) answer()
  assert.deepEqual((await Promise.all(reads)).filter((end) => end === 'refused').length, 1)
})
