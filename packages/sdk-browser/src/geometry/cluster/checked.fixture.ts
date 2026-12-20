// A server, a clock, a platform and bodies cut on their way in a test's hands, for the read
// policy's tests (`checked.test.ts`, `connectivity.test.ts`, `judge.test.ts`, `resume.test.ts`,
// `outage.test.ts`, `policyRefused.test.ts`, `importRefused.test.ts`, `shippedBytes.test.ts`) and the
// on-demand loader's (`../../session/host/onDemandJudged.test.ts`,
// `../../session/host/onDemandPolicy.test.ts`, `../../session/host/onDemandOwnAddress.test.ts`,
// `../../session/host/onDemandKept.test.ts`).
import type { TestContext } from 'node:test'
import { turns } from '../../../../../tests/kit/turns.ts'
import { forgetPolicy } from './policyRefusals.ts'

/** An answer: a status, the network's failure, or a whole answer made from the request. */
export type Answer = number | 'network' | ((url: string, init: RequestInit) => Response)

/** Where each test's clock starts: past the last one's, as the engine's clock only moves on — the
 *  connectivity gates keep when origins answered. */
let epoch = 0

/** Whether `init` is a connectivity probe's (`probe.ts`): a probe names its mode, `cors` or
 *  `no-cors`; a read never does. Not its cache: a ranged read goes past the cache too. */
export const isProbe = (init: RequestInit | undefined) => init?.mode !== undefined

/** A server answering each request with the next of `answers` (the last again once they run out),
 *  the clock and its timers in the test's hands, `Math.random` at `random`: when each request was
 *  sent since the test began and with what, and `run`, the clock moved ms by ms till `done` or `ms`
 *  passed. A probe (`isProbe`) takes no answer: it fails while the next one is the network's,
 *  and is answered else — an answer made from the request makes it too —, unless `reachable.now`
 *  says otherwise; when each went is `probes`. */
export function server(t: TestContext, answers: Answer[], random = 0.5) {
  const start = (epoch += 1e7),
    clock = { now: start }
  t.mock.method(performance, 'now', () => clock.now)
  t.mock.method(Math, 'random', () => random)
  t.mock.timers.reset()
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const sent: number[] = [],
    probes: number[] = [],
    asked: { url: string; init: RequestInit }[] = [],
    reachable = { now: undefined as boolean | undefined }
  const fetched = t.mock.method(
    globalThis,
    'fetch',
    async (url: string, init: RequestInit = {}) => {
      const answer = answers[Math.min(sent.length, answers.length - 1)]
      if (isProbe(init)) {
        probes.push(clock.now - start)
        if (typeof answer === 'function' && reachable.now === undefined) return answer(url, init)
        if (!(reachable.now ?? answer !== 'network')) throw new TypeError('Failed to fetch')
        return new Response(null, { status: 200 })
      }
      sent.push(clock.now - start)
      asked.push({ url: String(url), init })
      if (answer === 'network') throw new TypeError('Failed to fetch')
      if (typeof answer === 'function') return answer(String(url), init)
      return new Response(answer === 200 ? new Uint8Array([1, 2, 3, 4]) : '', { status: answer })
    },
  )
  const run = async (ms: number, done: () => boolean = () => false) => {
    await turns(6)
    for (let at = 0; at < ms && !done(); at++) {
      clock.now++
      t.mock.timers.tick(1)
      await turns(6)
    }
  }
  return { sent, probes, asked, run, fetched, answers, clock, reachable }
}

/** `promise`'s outcome as it stands. */
export function outcome<T>(promise: Promise<T>) {
  const state: { done: boolean; value?: T; error?: unknown } = { done: false }
  promise.then(
    (value) => Object.assign(state, { done: true, value }),
    (error: unknown) => Object.assign(state, { done: true, error }),
  )
  return state
}

/** The bytes `read` answers. */
export const bytesOf = async (read: Promise<Response>) => [
  ...new Uint8Array(await (await read).arrayBuffer()),
]

/** The version every answer of a test's file names. */
export const ETAG = '"v1"'

/** An answer of `bytes` with `headers`, its body cut on its way once they are given. */
export const cut =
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
export const part =
  (bytes: number[], from: number, size: number, headers: Record<string, string> = { etag: ETAG }) =>
  () =>
    new Response(new Uint8Array(bytes), {
      status: 206,
      headers: { ...headers, 'content-range': `bytes ${from}-${from + bytes.length - 1}/${size}` },
    })

/** The platform as a page's: offline while `online` is false, its `online` event dispatched by
 *  `back`; restored as the test ends. */
export function platform(t: TestContext) {
  const state = { online: true }
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => state.online })
  const target = new EventTarget()
  Object.assign(globalThis, {
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
  })
  t.after(() => {
    delete (navigator as { onLine?: boolean }).onLine
    delete (globalThis as { addEventListener?: unknown }).addEventListener
    delete (globalThis as { removeEventListener?: unknown }).removeEventListener
  })
  const back = () => {
    state.online = true
    target.dispatchEvent(new Event('online'))
  }
  /** An event the platform fires at the page (`securitypolicyviolation`). */
  const fire = (event: Event) => target.dispatchEvent(event)
  return { state, back, fire }
}

/** A `securitypolicyviolation` as the browser fires it: `blockedURI` refused by `directive`,
 *  `disposition` enforced unless said. */
export function violation(blockedURI: string, disposition = 'enforce', directive = 'connect-src') {
  return Object.assign(new Event('securitypolicyviolation'), {
    blockedURI,
    effectiveDirective: directive,
    violatedDirective: directive,
    disposition,
  })
}

/** A down network — every request fails — whose page policy, forgotten first, refuses the probes
 *  `refused` names (every probe unless said), each violation fired a task later as the browser
 *  fires it: the server's clock (`run`, `Math.random` at `random`) and the platform's hands. */
export function refusedProbes(
  t: TestContext,
  refused: (probe: URL) => boolean = () => true,
  random?: number,
) {
  forgetPolicy()
  const { fire, state, back } = platform(t)
  const { run, fetched } = server(t, ['network'], random)
  fetched.mock.mockImplementation(async (url: string, init: RequestInit = {}) => {
    if (isProbe(init) && refused(new URL(String(url))))
      setTimeout(() => fire(violation(String(url))), 0)
    throw new TypeError('Failed to fetch')
  })
  return { run, fire, state, back }
}
