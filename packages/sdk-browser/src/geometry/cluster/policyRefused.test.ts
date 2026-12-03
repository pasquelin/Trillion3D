// A read the page's security policy refuses (#1623): its request fails as the network's would, and
// the browser fires `securitypolicyviolation` naming the address — at the page or at a worker's
// scope. The read is refused at once by name, never waited on as an outage nor probed; a violation
// only reported blocks nothing, and one of another address refuses nothing here.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { checked, retriableError } from './checked.ts'
import { outcome, platform, server, violation } from './checked.fixture.ts'
import {
  codeMark,
  forgetPolicy,
  importRefusal,
  listenPolicy,
  refusedByPolicy,
} from './policyRefusals.ts'
import { probe, probeOutcome } from './probe.ts'

/** A server whose requests of `refused` the policy blocks: each fails by the network, its violation
 *  fired a task later, as the browser fires it; every other request answers 200. */
function policed(
  t: TestContext,
  refused: (url: string) => string | undefined,
  disposition?: string,
) {
  const { fire } = platform(t)
  const fixture = server(t, ['network'], 0)
  fixture.reachable.now = false // nothing reaches the CDN: neither a read nor a probe
  fixture.fetched.mock.mockImplementation(async (url: string, init: RequestInit = {}) => {
    const blocked = refused(String(url))
    if (init.cache === 'no-store') fixture.probes.push(0)
    else fixture.sent.push(0)
    if (blocked === undefined) return new Response(new Uint8Array([1]))
    setTimeout(() => fire(violation(blocked, disposition)), 0)
    throw new TypeError('Failed to fetch')
  })
  return fixture
}

test('a read the page policy refuses is refused at once by name, one request, no probe', async (t) => {
  const url = 'https://cdn.example/trillion3d/dist/kernels.wasm'
  const { sent, probes, run } = policed(t, (asked) =>
    asked.startsWith('https://cdn.') ? asked : undefined,
  )
  const read = outcome(checked(url))
  await run(1_000, () => read.done)
  assert.ok(read.done, 'refused within a second, not waited on as an outage')
  const error = read.error as { code: string; message: string; details: Record<string, unknown> }
  assert.equal(error.code, 'RESOURCE_BLOCKED_BY_POLICY')
  assert.match(
    error.message,
    /kernels\.wasm: refused by the page's Content-Security-Policy \(connect-src/,
  )
  assert.deepEqual(
    [error.details.url, error.details.cutOff, error.details.directive],
    [url, true, 'connect-src'],
  )
  assert.equal(
    retriableError(read.error),
    false,
    'it would fail again in this page: kept, not asked again',
  )
  assert.deepEqual([sent.length, probes.length], [1, 0])
  // Another read of that address asks nothing: the policy is known.
  const again = outcome(checked(url))
  await run(10, () => again.done)
  assert.equal((again.error as { code: string }).code, 'RESOURCE_BLOCKED_BY_POLICY')
  assert.equal(sent.length, 1)
})

test('a violation stripped to the origin refuses every address of that origin', async (t) => {
  const { sent, run } = policed(t, (asked) =>
    asked.startsWith('https://strip.example/') ? 'https://strip.example' : undefined,
  )
  const read = outcome(checked('https://strip.example/dist/blueNoise.bin'))
  await run(1_000, () => read.done)
  assert.equal((read.error as { code: string }).code, 'RESOURCE_BLOCKED_BY_POLICY')
  const other = outcome(checked('https://strip.example/dist/skinTable.bin'))
  await run(10, () => other.done)
  assert.equal((other.error as { code: string }).code, 'RESOURCE_BLOCKED_BY_POLICY')
  assert.equal(sent.length, 1)
})

test('a violation only reported blocks nothing: the read goes by the network policy', async (t) => {
  const { run } = policed(t, (asked) => asked, 'report')
  const read = outcome(checked('https://report.example/a.bin'))
  await run(1_000, () => read.done)
  assert.equal(read.done, false, 'still asked as the network would be')
})

test('a violation of another address refuses nothing: that read is answered', async (t) => {
  const { run } = policed(t, (asked) =>
    asked.endsWith('/blocked.bin') ? 'https://mixed.example/blocked.bin' : undefined,
  )
  const blocked = outcome(checked('https://mixed.example/blocked.bin'))
  await run(1_000, () => blocked.done)
  assert.equal((blocked.error as { code: string }).code, 'RESOURCE_BLOCKED_BY_POLICY')
  const open = outcome(checked('https://mixed.example/open.bin'))
  await run(100, () => open.done)
  assert.equal(open.value?.ok, true)
})

test('a read waiting at a gate closed meanwhile goes as its origin is refused: by name, at once', async (t) => {
  const { fire } = platform(t)
  const { run, sent } = server(t, ['network'], 0)
  // Three addresses failing together close the origin's gate, their violations not heard yet.
  for (const name of ['a', 'b', 'c'])
    void checked(`https://gate.example/${name}.bin`).catch(() => {})
  await run(5)
  const parked = outcome(checked('https://gate.example/d.bin'))
  await run(5)
  const before = sent.length
  fire(violation('https://gate.example'))
  await run(20, () => parked.done)
  assert.equal((parked.error as { code: string }).code, 'RESOURCE_BLOCKED_BY_POLICY')
  assert.equal(sent.length, before, 'refused before any request more')
})

test('a violation of another directive refuses no read: an image the policy blocked on that CDN', async (t) => {
  const { fire } = platform(t)
  const { run } = server(t, [200], 0)
  listenPolicy()
  fire(violation('https://img.example', 'enforce', 'img-src'))
  fire(violation('https://img.example/dist/kernels.wasm', 'enforce', 'script-src'))
  const read = outcome(checked('https://img.example/dist/kernels.wasm'))
  await run(10, () => read.done)
  assert.equal(read.value?.ok, true)
})

test('a default-src that stands for connect-src refuses as connect-src does', async (t) => {
  const { fire } = platform(t)
  listenPolicy()
  const event = Object.assign(new Event('securitypolicyviolation'), {
    blockedURI: 'https://default.example/a.bin',
    violatedDirective: 'default-src',
    disposition: 'enforce',
  })
  fire(event)
  assert.ok(refusedByPolicy('https://default.example/a.bin', 'https://default.example'))
})

test('a probe the policy refused is not kept: the refusals stay one per address read', async (t) => {
  const { fire } = platform(t)
  listenPolicy()
  const probe = 'https://probe.example/a.bin?t3d-probe=load-1'
  fire(violation(probe))
  assert.equal(refusedByPolicy(probe, 'https://probe.example'), undefined)
})

test('the advice names the directive the policy wrote: a policy of default-src alone is told default-src', async (t) => {
  const { fire } = platform(t)
  const { run } = server(t, ['network'], 0)
  listenPolicy()
  // Chrome names the directive applied in both fields; the policy itself says what was written.
  fire(
    Object.assign(new Event('securitypolicyviolation'), {
      blockedURI: 'https://written.example/a.bin',
      effectiveDirective: 'connect-src',
      violatedDirective: 'connect-src',
      originalPolicy: "default-src 'self' https://written.example/img/",
      disposition: 'enforce',
    }),
  )
  const read = outcome(checked('https://written.example/a.bin'))
  await run(10, () => read.done)
  const error = read.error as { message: string; details: Record<string, unknown> }
  assert.match(error.message, /allow that origin in default-src/)
  assert.deepEqual([error.details.directive, error.details.written], ['connect-src', 'default-src'])
  // An engine that names the written one in `violatedDirective` is told it alike.
  fire(
    Object.assign(new Event('securitypolicyviolation'), {
      blockedURI: 'https://legacy.example/a.bin',
      effectiveDirective: 'connect-src',
      violatedDirective: 'default-src',
      disposition: 'enforce',
    }),
  )
  const legacy = outcome(checked('https://legacy.example/a.bin'))
  await run(10, () => legacy.done)
  assert.match((legacy.error as Error).message, /allow that origin in default-src/)
})

/** An address of the engine's own code: its chunks lie beside its modules. */
const chunk = (name: string) => new URL(`./${name}`, import.meta.url).href

test('an import of code the policy refuses is told to the imports, the directive the page wrote named, and refuses no read', async (t) => {
  const { fire } = platform(t)
  forgetPolicy()
  const url = chunk('trillion3d-explorer-X.js')
  const asked = importRefusal(url, codeMark())
  fire(
    Object.assign(violation(url, 'enforce', 'script-src-elem'), {
      originalPolicy: "default-src 'self'; script-src https://chunks.example/dist/trillion3d.js",
    }),
  )
  assert.deepEqual(await asked, {
    blocked: url,
    directive: 'script-src-elem',
    written: 'script-src',
  })
  assert.equal(refusedByPolicy(url, new URL(url).origin), undefined, 'no read refused')
  assert.equal((await importRefusal(url, codeMark()))?.blocked, url, 'kept for its address')
})

test('only the engine’s own code is kept, and an import whose error names no address takes only a violation heard since it was sent', async (t) => {
  const { fire } = platform(t)
  forgetPolicy()
  listenPolicy()
  const page = 'https://page.example/app/widget.js'
  fire(violation(page, 'enforce', 'script-src-elem'))
  assert.equal(await importRefusal(page, 0), undefined, 'a page’s own script: not the engine’s')
  fire(violation(chunk('trillion3d-fogCode-X.js'), 'enforce', 'script-src-elem'))
  const sent = codeMark()
  assert.equal(await importRefusal(undefined, sent), undefined, 'heard before it was sent')
  const unnamed = importRefusal(undefined, sent)
  fire(violation(chunk('trillion3d-waterCode-X.js'), 'enforce', 'script-src-elem'))
  assert.equal((await unnamed)?.blocked, chunk('trillion3d-waterCode-X.js'))
})

test('the source tree’s modules are the engine’s code too, wherever their folder', async (t) => {
  const { fire } = platform(t)
  forgetPolicy()
  listenPolicy()
  const sent = codeMark()
  const url = new URL('../../modules/sky/skyCode.ts', import.meta.url).href
  const asked = importRefusal(url, sent)
  fire(violation(url, 'enforce', 'script-src-elem'))
  assert.equal((await asked)?.blocked, url)
})

test('an import refused for a chunk it depends on is refused, the violation heard even before it rejected', async (t) => {
  const { fire } = platform(t)
  forgetPolicy()
  listenPolicy()
  const sent = codeMark()
  fire(violation(chunk('trillion3d-shared-X.js'), 'enforce', 'script-src-elem'))
  const asked = await importRefusal(chunk('trillion3d-skyCode-X.js'), sent)
  assert.equal(asked?.blocked, chunk('trillion3d-shared-X.js'))
  const safari = codeMark()
  fire(violation(chunk('trillion3d-shared-Y.js'), 'enforce', 'script-src-elem'))
  assert.equal((await importRefusal(undefined, safari))?.blocked, chunk('trillion3d-shared-Y.js'))
})

test('an import is never refused by another import’s chunk: two families, one refused, the other failing by the network', async (t) => {
  const { fire } = platform(t)
  forgetPolicy()
  listenPolicy()
  const sent = codeMark()
  const refused = chunk('trillion3d-decalCode-X.js'),
    other = chunk('trillion3d-markCode-X.js')
  const mine = importRefusal(refused, sent),
    theirs = importRefusal(other, sent)
  fire(violation(refused, 'enforce', 'script-src-elem'))
  assert.equal((await mine)?.blocked, refused)
  assert.equal(await theirs, undefined, 'its own failure: the network’s')
})

test('a probe the policy refused is kept as its address’s: a later probe there cannot tell, another is silent', async (t) => {
  const { fire } = platform(t)
  forgetPolicy()
  listenPolicy()
  fire(violation('https://probe.example/dist/a.js?t3d-probe=load-1'))
  t.mock.method(globalThis, 'fetch', async () => {
    throw new TypeError('Failed to fetch')
  })
  assert.equal(await probeOutcome('https://probe.example/dist/a.js'), 'unprobeable')
  assert.equal(await probeOutcome('https://probe.example/dist/b.js'), 'silent')
  assert.equal(await probe('https://probe.example/dist/a.js'), false, 'never taken for an answer')
})

test('the probes refused are bounded: the oldest let go once 256 more were refused', async (t) => {
  const { fire } = platform(t)
  forgetPolicy()
  listenPolicy()
  t.mock.method(globalThis, 'fetch', async () => {
    throw new TypeError('Failed to fetch')
  })
  for (let n = 0; n <= 256; n++) fire(violation(`https://many.example/${n}.bin?t3d-probe=x-${n}`))
  assert.equal(await probeOutcome('https://many.example/0.bin'), 'silent', 'the oldest let go')
  assert.equal(await probeOutcome('https://many.example/256.bin'), 'unprobeable')
})

test('an outage on an origin whose root the policy refuses to probe is still an outage: the read waits, never cut off', async (t) => {
  // `connect-src https://only-data.example/data/`: the reads' folder allowed, the origin's root not.
  forgetPolicy()
  const { fire } = platform(t)
  const { run, fetched } = server(t, ['network'], 0)
  fetched.mock.mockImplementation(async (url: string, init: RequestInit = {}) => {
    if (init.cache === 'no-store' && new URL(String(url)).pathname === '/')
      setTimeout(() => fire(violation(String(url))), 0)
    throw new TypeError('Failed to fetch')
  })
  const read = outcome(checked('https://only-data.example/data/a.bin'))
  await run(60_000, () => read.done)
  assert.deepEqual([read.done, read.error], [false, undefined], 'it waits for the network')
})
