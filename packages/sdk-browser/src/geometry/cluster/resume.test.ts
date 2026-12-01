// A body cut on its way is taken up where it stopped, the same version of the file alone: its rest
// by a Range from that byte and an If-Range on its version, each byte given once; a file that changed
// meanwhile, a server that does not resume, a version or a range the page may not read, fail the
// read, named, rather than splice two files; another origin's rest goes by its Range alone; a
// refusal on the way keeps its status; a body cancelled while it waits asks nothing more.
import test from 'node:test'
import assert from 'node:assert/strict'
import { checked, refusedStatus, transientError } from './checked.ts'
import { link } from './connectivity.ts'
import { bytesOf, outcome, server, type Answer } from './checked.fixture.ts'

const ETAG = '"v1"'

/** An answer of `bytes` with `headers`, its body cut on its way once they are given. */
const cut =
  (bytes: number[], headers: Record<string, string> = { etag: ETAG }, status = 200): Answer =>
  () => {
    let given = false
    const body = new ReadableStream({
      pull(stream) {
        if (given || !bytes.length) return stream.error(new TypeError('network error'))
        given = true
        stream.enqueue(new Uint8Array(bytes))
      },
    })
    return new Response(body, { status, headers })
  }

/** A 206 of `bytes` from byte `from` of a file of `size`, with `headers`. */
const part =
  (bytes: number[], from: number, size: number, headers: Record<string, string> = { etag: ETAG }) =>
  () =>
    new Response(new Uint8Array(bytes), {
      status: 206,
      headers: { ...headers, 'content-range': `bytes ${from}-${from + bytes.length - 1}/${size}` },
    })

/** The read of `url` with `request`, its bytes or its failure, the clock run till it settles. */
async function settled(
  run: (ms: number, done: () => boolean) => Promise<void>,
  read: Promise<Response>,
) {
  const bytes = outcome(bytesOf(read))
  await run(100, () => bytes.done)
  return bytes
}

test('a body cut on its way is taken up where it stopped: its rest alone, on the same version', async (t) => {
  const { asked, run } = server(t, [cut([1, 2]), part([3, 4], 2, 4)], 0)
  const bytes = await settled(run, checked('http://resume/a.bin'))
  assert.deepEqual(bytes.value, [1, 2, 3, 4], 'each byte given once')
  const again = new Headers(asked[1].init.headers)
  assert.deepEqual([again.get('range'), again.get('if-range')], ['bytes=2-', ETAG])
})

test('a range cut on its way is taken up within that range', async (t) => {
  const range = { headers: { Range: 'bytes=10-13' } }
  const first = cut([1], { etag: ETAG, 'content-range': 'bytes 10-13/20' }, 206)
  const { asked, run } = server(t, [first, part([2, 3, 4], 11, 20)], 0)
  const bytes = await settled(run, checked('http://resume/a.bin', undefined, range))
  assert.deepEqual(bytes.value, [1, 2, 3, 4])
  assert.equal(new Headers(asked[1].init.headers).get('range'), 'bytes=11-13')
})

test('a range answered short of what it announced is taken up from where it stopped', async (t) => {
  const short = part([1, 2], 0, 10)
  const announced = () => {
    const answer = short()
    answer.headers.set('content-range', 'bytes 0-3/10')
    return answer
  }
  const { run } = server(t, [announced, part([3, 4], 2, 10)], 0)
  const read = checked('http://resume/a.bin', undefined, { headers: { Range: 'bytes=0-3' } })
  assert.deepEqual((await settled(run, read)).value, [1, 2, 3, 4])
})

test('a file that changed while it was read fails the read, named: never two files spliced', async (t) => {
  const changed = () => new Response(new Uint8Array([9, 9, 9, 9]), { headers: { etag: '"v2"' } })
  const { run } = server(t, [cut([1, 2]), changed], 0)
  const bytes = await settled(run, checked('http://resume/a.bin'))
  assert.match(String(bytes.error), /the file changed while it was read/)
  assert.equal(refusedStatus(bytes.error), null, 'a cause that may pass: read again whole, later')
})

test('a cut file whose version the page cannot read fails the read, named, rather than splice', async (t) => {
  const { sent, run } = server(t, [cut([1, 2], {}), 200], 0)
  const bytes = await settled(run, checked('http://resume/a.bin'))
  assert.match(String(bytes.error), /cannot resume: headers not exposed/)
  assert.equal(sent.length, 1, 'nothing asked that could not be joined')
})

test('a rest of another version or another size is no rest of the file: the read fails, named', async (t) => {
  const range = { etag: ETAG, 'content-range': 'bytes 0-3/4' }
  for (const rest of [part([3, 4], 2, 4, { etag: '"v2"' }), part([3, 4], 2, 9)]) {
    t.mock.restoreAll()
    const { run } = server(t, [cut([1, 2], range, 206), rest], 0)
    const read = checked('http://resume/a.bin', undefined, { headers: { Range: 'bytes=0-3' } })
    assert.match(String((await settled(run, read)).error), /the file changed while it was read/)
  }
})

test('a whole file’s rest of another size than its Content-Length said is no rest of it', async (t) => {
  const first = cut([1, 2], { etag: ETAG, 'content-length': '4' })
  const { run } = server(t, [first, part([3, 4], 2, 9)], 0)
  const bytes = await settled(run, checked('http://resume/a.bin'))
  assert.match(String(bytes.error), /the file changed while it was read/)
})

test('a server that answers the rest whole, the same version, does not resume: the read fails, named', async (t) => {
  const whole = () => new Response(new Uint8Array([1, 2, 3, 4]), { headers: { etag: ETAG } })
  const { run } = server(t, [cut([1, 2]), whole], 0)
  const bytes = await settled(run, checked('http://resume/a.bin'))
  assert.match(String(bytes.error), /the server does not resume a body/)
})

test('another origin’s body is taken up by its Range alone: an If-Range would ask a preflight', async (t) => {
  Object.defineProperty(globalThis, 'location', {
    configurable: true,
    value: { origin: 'http://page', href: 'http://page/' },
  })
  t.after(() => Reflect.deleteProperty(globalThis, 'location'))
  const { asked, run } = server(t, [cut([1, 2]), part([3, 4], 2, 4)], 0)
  const bytes = await settled(run, checked('http://resume/a.bin'))
  const again = new Headers(asked[1].init.headers)
  assert.deepEqual(
    [bytes.value, again.get('range'), again.get('if-range')],
    [[1, 2, 3, 4], 'bytes=2-', null],
  )
})

test('a refusal met taking a body up keeps its status', async (t) => {
  const { run } = server(t, [cut([1, 2]), 404], 0)
  const bytes = await settled(run, checked('http://resume/a.bin'))
  assert.equal(refusedStatus(bytes.error), 404)
})

test('a body cut before its first byte is read anew, whole', async (t) => {
  const { asked, run } = server(t, [cut([]), 200], 0)
  const bytes = await settled(run, checked('http://resume/a.bin'))
  assert.deepEqual(bytes.value, [1, 2, 3, 4])
  assert.equal(new Headers(asked[1].init.headers).get('range'), null)
})

test('a body cancelled while its cut waits asks nothing more', async (t) => {
  const { sent, run } = server(t, [cut([1, 2]), part([3, 4], 2, 4)])
  const response = await checked('http://resume/a.bin')
  const reader = response.body!.getReader()
  assert.deepEqual([...(await reader.read()).value!], [1, 2])
  const next = reader.read() // the cut: its wait runs
  await run(1)
  await reader.cancel()
  await next
  await run(1_000)
  assert.equal(sent.length, 1, 'cancelled: its rest never asked')
})

test('a 206 that names no range is read as it comes: no cut seen where none is', async (t) => {
  const unnamed = () => new Response(new Uint8Array([1, 2]), { status: 206 })
  const { sent, run } = server(t, [unnamed], 0)
  const read = checked('http://resume/a.bin', undefined, { headers: { Range: 'bytes=0-1' } })
  assert.deepEqual([(await settled(run, read)).value, sent.length], [[1, 2], 1])
})

test('a size unknown (`*`) is no other size: the rest of such a range is taken up', async (t) => {
  const range = { etag: ETAG, 'content-range': 'bytes 0-3/*' }
  const { run } = server(t, [cut([1, 2], range, 206), part([3, 4], 2, 4)], 0)
  const read = checked('http://resume/a.bin', undefined, { headers: { Range: 'bytes=0-3' } })
  assert.deepEqual((await settled(run, read)).value, [1, 2, 3, 4])
})

test('a body that fails before its first byte every time is refused by name, its origin left open', async (t) => {
  const broken = () =>
    new Response(
      new ReadableStream({
        pull: (body) => body.error(new TypeError('ERR_CONTENT_DECODING_FAILED')),
      }),
      { headers: { etag: ETAG } },
    )
  const { sent, probes, run } = server(t, [broken], 0)
  const bytes = await settled(run, checked('http://zero/a.bin'))
  assert.match(String(bytes.error), /ERR_CONTENT_DECODING_FAILED/)
  assert.equal(transientError(bytes.error), true, 'a cause that may pass: its owner waits it out')
  // Its sixth cut judged: its origin's probe answers — the body is at fault, its gate left open.
  assert.deepEqual([sent.length, probes.length, link.ready('http://zero')], [6, 1, undefined])
})

test('an encoded body cut on its way is not taken up by a Range: refused by name', async (t) => {
  const { run } = server(t, [cut([1, 2], { etag: ETAG, 'content-encoding': 'gzip' }), 200], 0)
  const bytes = await settled(run, checked('http://resume/a.bin'))
  assert.match(String(bytes.error), /cannot resume an encoded body/)
})

test('a body cancelled while its rest is asked lets that request go', async (t) => {
  let restSignal: AbortSignal | undefined
  const pending = (_: string, init: RequestInit) => {
    restSignal = init.signal ?? undefined
    return new Promise<never>(() => {}) as unknown as Response
  }
  const { run } = server(t, [cut([1, 2]), pending], 0)
  const reader = (await checked('http://resume/a.bin')).body!.getReader()
  await reader.read()
  void reader.read().catch(() => {}) // the cut: its rest asked
  await run(10, () => restSignal !== undefined)
  await reader.cancel()
  assert.equal(restSignal?.aborted, true)
})

test('a body reset past its last announced byte is whole: nothing more asked', async (t) => {
  const whole = () =>
    new Response(
      new ReadableStream({
        start(body) {
          body.enqueue(new Uint8Array([1, 2]))
        },
        pull(body) {
          body.error(new TypeError('stream reset'))
        },
      }),
      { status: 206, headers: { etag: ETAG, 'content-range': 'bytes 0-1/2' } },
    )
  const { sent, run } = server(t, [whole], 0)
  const read = checked('http://resume/a.bin', undefined, { headers: { Range: 'bytes=0-1' } })
  assert.deepEqual([(await settled(run, read)).value, sent.length], [[1, 2], 1])
})

test('an answer with no headers to read, a stand-in’s, is given as it is: never resumed, never thrown', async (t) => {
  const torn = { ok: true, status: 200, arrayBuffer: () => Promise.reject(new Error('torn')) }
  server(t, [() => torn as unknown as Response], 0)
  const read = await checked('http://stand-in/a.bin')
  assert.equal(read, torn)
})
