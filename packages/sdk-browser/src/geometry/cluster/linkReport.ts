/**
 * THE LINK REPORTED ACROSS THREADS: what a worker's reads wait on, and what its page's policy
 * refused, told to the thread that started it — a world's loading is read on the page, and a read
 * waits at its own thread's gate (`connectivity.ts`), refused by its own thread's violations
 * (`policyRefusals.ts`). A worker posts each change up (`reportUp`); the thread that started it
 * hears it (`workerLink.ts`) and takes it as its own, a worker that started threads passing it up
 * in turn. It imports nothing, so a worker loads it alone.
 */

/** @internal The message's mark: a worker's own messages carry their own protocols, never this
 *  one. */
export const LINK_REPORT = 'trillion3d-link'

/** What a violation said: the address it blocked, the directive that blocked it, and the directive
 *  the policy wrote for it where that is another — `default-src` standing for the one applied —:
 *  the one a page edits. */
export type PolicyRefusal = {
  readonly blocked: string
  readonly directive: string
  readonly written?: string
}

/** A report: the host the worker's reads wait on (`null`: none), or an address its policy refused. */
export type LinkReport = {
  readonly protocol: typeof LINK_REPORT
  readonly waits?: string | null
  readonly refused?: PolicyRefusal
}

/** Whether `data` is a report (`LinkReport`). */
export const isLinkReport = (data: unknown): data is LinkReport =>
  (data as Partial<LinkReport> | null)?.protocol === LINK_REPORT

/** A dedicated worker's scope, which the repository's DOM library does not type: none on a page,
 *  nor in Node. */
const Dedicated = (globalThis as { DedicatedWorkerGlobalScope?: abstract new () => object })
  .DedicatedWorkerGlobalScope

/** The name the engine starts each of its workers under (`startModuleWorker`): what tells a worker
 *  it was started by the engine, which hears its reports — never a host's own worker that runs the
 *  engine, whose starter knows no such message. */
export const ENGINE_WORKER = 'trillion3d'

/** @internal Whether `scope`, a worker's, was started by the engine (`ENGINE_WORKER`). */
export const engineWorker = (scope: { name?: string }) => scope.name === ENGINE_WORKER

/** Where this thread's reports go: the thread that started it, where it is a dedicated worker the
 *  engine started; none on a page, in a host's own worker, nor in Node. A test hands its own
 *  (`reportTo`). */
let up: ((report: LinkReport) => void) | undefined =
  Dedicated && globalThis instanceof Dedicated && engineWorker(globalThis as { name?: string })
    ? (report) =>
        (globalThis as unknown as { postMessage(message: unknown): void }).postMessage(report)
    : undefined

/** Whether this thread's reports go anywhere (`reportUp`). */
export const reportsUp = () => up !== undefined

/** Tells `report` to the thread that started this one, where it is a worker. */
export const reportUp = (report: Omit<LinkReport, 'protocol'>) =>
  up?.({ protocol: LINK_REPORT, ...report })

/** @internal This thread's reports go to `post` from now on (a test's worker). */
export const reportTo = (post: ((report: LinkReport) => void) | undefined) => void (up = post)
