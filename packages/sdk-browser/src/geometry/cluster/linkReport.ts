/**
 * THE LINK REPORTED ACROSS THREADS: what a worker's reads wait on, and what its page's policy
 * refused, told to the thread that started it — a world's loading is read on the page, and a read
 * waits at its own thread's gate (`connectivity.ts`), refused by its own thread's violations
 * (`policyRefusals.ts`). A worker posts each change up (`reportUp`); the thread that started it
 * hears it (`workerLink.ts`) and takes it as its own, a worker that started threads passing it up
 * in turn. It imports nothing, so a worker loads it alone.
 */

/** The message's mark: a worker's own messages carry their own protocols, never this one. */
export const LINK_REPORT = 'trillion3d-link'

/** A report: the host the worker's reads wait on (`null`: none), or an address its policy refused. */
export type LinkReport = {
  readonly protocol: typeof LINK_REPORT
  readonly waits?: string | null
  readonly refused?: { readonly blocked: string; readonly directive: string }
}

/** Whether `data` is a report (`LinkReport`). */
export const isLinkReport = (data: unknown): data is LinkReport =>
  (data as Partial<LinkReport> | null)?.protocol === LINK_REPORT

type Scope = { postMessage?: (message: unknown) => void }

/** Where this thread's reports go: the thread that started it, where it is a worker; none on a
 *  page, nor in Node. A test hands its own (`reportTo`). */
let up: ((report: LinkReport) => void) | undefined = (() => {
  const scope = globalThis as Scope & typeof globalThis
  const worker =
    typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope === 'function' &&
    scope instanceof
      (globalThis as unknown as { WorkerGlobalScope: abstract new () => object }).WorkerGlobalScope
  return worker && scope.postMessage ? (report) => scope.postMessage!(report) : undefined
})()

/** Tells `report` to the thread that started this one, where it is a worker. */
export const reportUp = (report: Omit<LinkReport, 'protocol'>) =>
  up?.({ protocol: LINK_REPORT, ...report })

/** @internal This thread's reports go to `post` from now on (a test's worker). */
export const reportTo = (post: ((report: LinkReport) => void) | undefined) => void (up = post)
