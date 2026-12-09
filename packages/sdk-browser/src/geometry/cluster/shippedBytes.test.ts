// A shipped file no image waits for leaves the network to those one does: the blue noise is fetched
// at a low priority; what a request carries besides (a Range) goes with it unchanged. A file the
// page's policy refuses to fetch is read from its copy as code, where it ships one (#1623).
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { checked, retriableError } from './checked.ts'
import { platform, server, violation } from './checked.fixture.ts'
import { listenPolicy } from './policyRefusals.ts'
import { shippedBytes, shippedFile, sourceBytes } from './shippedBytes.ts'
import type { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { codeCopy } from '../../../../../scripts/build/code-copies.ts'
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
    checked('https://cdn.example/a.bin', undefined, { headers: { Range: 'bytes=0-3' } }),
  )
  assert.equal(new Headers(asked[0].init.headers).get('range'), 'bytes=0-3')
  assert.equal(asked[0].init.priority, undefined)
})

/** A copy as code of `bytes`, as the build writes it (`codeCopy`), at a `data:` address of its own:
 *  `tag` keeps it apart from another test's in the module map. */
const copyOf = (bytes: number[], tag: string) =>
  `data:text/javascript,/*${tag}*/${encodeURIComponent(codeCopy(new Uint8Array(bytes)))}`

/** The page's policy refusing every fetch of `origin` (`connect-src`), heard before any read. */
function refusing(t: TestContext, origin: string) {
  const { fire } = platform(t)
  listenPolicy()
  fire(violation(origin))
  return server(t, [200], 0)
}

test('a file the page policy refuses to fetch is read from its copy as code, with no request', async (t) => {
  const { sent } = refusing(t, 'https://copied.example')
  const bytes = await shippedBytes('https://copied.example/dist/kernels.wasm', {
    copy: copyOf([0, 97, 115, 109, 255], 'copied'),
  })
  assert.deepEqual([...(await sourceBytes(bytes))], [0, 97, 115, 109, 255])
  assert.equal(sent.length, 0)
})

test('a file with no copy keeps the policy refusal, kept as one that would fail again', async (t) => {
  refusing(t, 'https://uncopied.example')
  await assert.rejects(
    shippedBytes('https://uncopied.example/dist/cloudNoise.bin'),
    (error: EngineError) => error.code === 'RESOURCE_BLOCKED_BY_POLICY' && !retriableError(error),
  )
})

test('a copy that does not load is a read that may pass, the policy named', async (t) => {
  refusing(t, 'https://lost.example')
  await assert.rejects(
    shippedBytes('https://lost.example/dist/kernels.wasm', {
      copy: 'data:text/javascript,throw new Error("broken copy")',
    }),
    (error: EngineError) => {
      assert.equal(error.code, 'RESOURCE_HTTP_ERROR')
      assert.match(
        error.message,
        /Content-Security-Policy .*its copy as code .* did not load either/,
      )
      assert.equal(retriableError(error), true, 'asked again at the next read')
      return true
    },
  )
})

test('a copy that holds no bytes is the engine’s own defect, said by name', async (t) => {
  refusing(t, 'https://empty.example')
  await assert.rejects(
    shippedBytes('https://empty.example/dist/kernels.wasm', {
      copy: 'data:text/javascript,export default 1',
    }),
    (error: EngineError) => error.code === 'INTERNAL' && /no copy of/.test(error.message),
  )
})

test('a fetch refused for another cause never reads the copy', async (t) => {
  server(t, [404], 0)
  await assert.rejects(
    shippedBytes('https://missing.example/dist/kernels.wasm', {
      copy: 'data:text/javascript,throw new Error("the copy was read")',
    }),
    (error: EngineError) => error.code === 'RESOURCE_HTTP_ERROR' && error.details.status === 404,
  )
})

test('a shipped file is read once, refused at another size, and read again after a failure', async () => {
  let reads = 0
  const read = shippedFile(
    'test table',
    4,
    async () => new Uint8Array(++reads),
    (bytes) => bytes,
  )
  await assert.rejects(read(), /^RangeError: the test table holds 1 bytes, not 4$/)
  await assert.rejects(read(), /holds 2 bytes/, 'the failed read asked again')
  const host = new Uint8Array([1, 2, 3, 4])
  assert.deepEqual(await read(host), host, 'the bytes the host supplies')
  assert.equal(await read(), await read(host), 'read once: the same answer after')
  assert.equal(reads, 2)
})
