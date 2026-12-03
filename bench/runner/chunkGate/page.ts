// The chunk gate proof's page (`chunkGate.ts`): a fresh context on the server's blank page, its
// policy violations and `online` events kept, every import of the family's chunk counted; the
// bundle imported, the family asked by its public call, and what that call ended in read back.
import { errors, type Browser, type Page } from 'playwright'
import { ENTRY, type GateServer } from './server.ts'

/** The query of a gate's probe (`probe.ts`): a request carrying it is no import. */
export const PROBE_QUERY = 't3d-probe'

/** What the page's family call ended in, read back through JSON. */
export type Outcome = {
  landed: boolean
  ms: number
  code?: string
  message?: string
  directive?: string
  written?: string
  blocked?: string
}

export type Violation = {
  blockedURI: string
  effectiveDirective: string
  violatedDirective: string
  disposition: string
}

/** What the page keeps on its global scope for the proof. */
interface PageScope {
  ragdoll?: { catalogue(): Promise<unknown> }
  outcome?: Outcome
  violations: Violation[]
  onlines: number
}

/** What hears a case's page: `note` prints an event as it happens; `closing` says the case's own
 *  cleanup began — the browser closed by its runner —, so a close is no event. */
export type Watch = { note: (what: string) => void; closing: () => boolean }

/** A fresh context and page of `browser` under `csp`, the server's faults cleared; `imports` the
 *  times every request of `chunk` (a path) that is no probe was sent. Told to `watch` as it
 *  happens: the page crashing, an error it did not catch, the page or its context closed by
 *  anything but this case's cleanup — its `close`, or its runner's (`watch.closing`). `close`
 *  never throws: its failure is noted, the case's first error left to say what went wrong. */
export async function opened(
  browser: Browser,
  server: GateServer,
  chunk: string,
  { note, closing }: Watch,
  csp?: string,
) {
  server.control.csp = csp
  server.control.faults.clear()
  server.control.log = undefined
  let ours = false
  const closed = (what: string) => ours || closing() || note(`${what} closed`)
  const context = await browser.newContext()
  context.on('close', () => closed('context'))
  await context.addInitScript(() => {
    const scope = globalThis as unknown as PageScope
    scope.violations = []
    scope.onlines = 0
    addEventListener('securitypolicyviolation', (event) =>
      scope.violations.push({
        blockedURI: event.blockedURI,
        effectiveDirective: event.effectiveDirective,
        violatedDirective: event.violatedDirective,
        disposition: event.disposition,
      }),
    )
    addEventListener('online', () => scope.onlines++)
  })
  const imports: number[] = []
  context.on('request', (request) => {
    const url = new URL(request.url())
    if (url.pathname === chunk && !url.searchParams.has(PROBE_QUERY)) imports.push(Date.now())
  })
  const page = await context.newPage()
  page.on('crash', () => note('page crashed'))
  page.on('close', () => closed('page'))
  page.on('pageerror', (error) => note(`page error: ${error.message}`))
  await page.goto(`${server.origin}/`)
  const close = () => {
    ours = true
    return context.close().catch((error: Error) => note(`closing threw: ${error.message}`))
  }
  return { page, imports, close }
}

/** The bundle imported by the page, its `ragdoll` kept. */
export const loadEngine = (page: Page) =>
  page.evaluate(async (entry) => {
    const scope = globalThis as unknown as PageScope
    scope.ragdoll = ((await import(entry)) as Pick<PageScope, 'ragdoll'>).ragdoll
  }, ENTRY)

/** The family asked by its public call (`ragdoll.catalogue()`); its outcome kept once it settles. */
export const askFamily = (page: Page) =>
  page.evaluate(() => {
    const scope = globalThis as unknown as PageScope
    const started = performance.now()
    scope.outcome = undefined
    scope.ragdoll!.catalogue().then(
      () => (scope.outcome = { landed: true, ms: performance.now() - started }),
      (error: { code?: string; message?: string; details?: Record<string, unknown> }) => {
        const details = error?.details ?? {}
        const word = (key: string) =>
          typeof details[key] === 'string' ? (details[key] as string) : undefined
        scope.outcome = {
          landed: false,
          ms: performance.now() - started,
          code: error?.code,
          message: String(error?.message ?? error),
          directive: word('directive'),
          written: word('written'),
          blocked: word('blocked'),
        }
      },
    )
  })

/** The family's outcome within `bound` ms, `undefined` while it still waits; any other failure
 *  than the bound passing — the page closed, crashed — thrown as it came. */
export async function outcomeWithin(page: Page, bound: number) {
  try {
    await page.waitForFunction(
      () => (globalThis as unknown as PageScope).outcome !== undefined,
      null,
      { timeout: bound, polling: 100 },
    )
  } catch (error) {
    if (error instanceof errors.TimeoutError) return undefined
    throw error
  }
  return page.evaluate(() => (globalThis as unknown as PageScope).outcome)
}

/** The policy violations the page heard. */
export const violations = (page: Page) =>
  page.evaluate(() => (globalThis as unknown as PageScope).violations)

/** The `online` events the page heard. */
export const onlineEvents = (page: Page) =>
  page.evaluate(() => (globalThis as unknown as PageScope).onlines)

/** An outcome in words, with the imports it took. */
export const said = (outcome: Outcome | undefined, imports: number) =>
  outcome === undefined
    ? `still waiting (${imports} imports)`
    : outcome.landed
      ? `landed after ${imports} imports`
      : `${outcome.code} after ${imports} imports: ${outcome.message}`
