/**
 * THE LINK OF A WORKER THIS THREAD STARTED, heard (`linkReport.ts`): the host its reads wait on
 * becomes one this thread's `link.waits` says — a world's loading says it as `network` —, and an
 * address its page's policy refused becomes one this thread refuses, by name, with no request. Its
 * reports stop there: the worker's own listeners never see them. A worker that fails or is
 * terminated waits on nothing more.
 */
import { link } from './connectivity.ts'
import { isLinkReport } from './linkReport.ts'
import { notePolicyRefusal } from './policyRefusals.ts'

/** Hears `worker`'s reports from now on, before any listener its starter adds; returns `worker`.
 *  A stand-in with no events (a test's) is returned as it is. */
export function hearWorker(worker: Worker) {
  if (typeof worker.addEventListener !== 'function') return worker
  worker.addEventListener('message', (event: MessageEvent) => {
    const report: unknown = event.data
    if (!isLinkReport(report)) return
    event.stopImmediatePropagation()
    if (report.refused) notePolicyRefusal(report.refused)
    if (report.waits !== undefined) link.heard(worker, report.waits ?? undefined)
  })
  const gone = () => link.heard(worker, undefined)
  worker.addEventListener('error', gone)
  const terminate = worker.terminate.bind(worker)
  worker.terminate = () => {
    gone()
    terminate()
  }
  return worker
}
