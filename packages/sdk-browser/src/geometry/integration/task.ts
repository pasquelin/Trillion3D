import { cpuNow, msSince } from '../../diagnostic/time/stopwatch.ts'
import {
  createPageIntegrationPlan,
  planPageIntegration,
} from '../../../../sdk-core/src/page/integrationPlan.ts'
import {
  PAGE_INTEGRATION_PROTOCOL,
  PAGE_SLICE_STRIDE,
  PAGE_SPEC_STRIDE,
} from '../../../../sdk-core/src/page/integrationContracts.ts'
import type {
  PageIntegrationAnswer,
  PageIntegrationRequest,
} from '../../../../sdk-core/src/page/integrationContracts.ts'
import type { PageIntegrationPlan } from '../../../../sdk-core/src/page/integrationPlan.ts'

/** The cards a runner keeps, the latest asked: a page made at run time has an address of its own,
 *  never given twice (`../streaming/served.ts`), and a page that cuts again and again would keep
 *  every card it ever made. */
export const PAGE_SPECS_KEPT = 4096

/** `key` made the one asked last of `kept`, given `value`: past `PAGE_SPECS_KEPT`, the one asked
 *  longest ago goes — the runner's cards, and what the host knows the lane keeps, in one order. */
export function askedLast<K, V>(kept: Map<K, V>, key: K, value: V) {
  kept.delete(key)
  kept.set(key, value)
  if (kept.size > PAGE_SPECS_KEPT) kept.delete(kept.keys().next().value!)
  return value
}

/**
 * Integration-contract task, once for both transports: the worker runs it on its thread, the
 * fallback runs it on the main thread, and both return the same answer.
 *
 * The runner keeps the card of each address: it depends only on the catalogue, so the second
 * arrival of the same request has only an integer left to send. It keeps the cards of the
 * `PAGE_SPECS_KEPT` addresses asked last. An arrival whose card is missing — never sent, or let
 * go — is refused rather than guessed: the caller then falls back in-line, with its own.
 */
export function createPageIntegrationRunner() {
  const specsByUrl = new Map<string, Int32Array>()
  /** One plan, reused: the answer copies the buffers to their size to transfer them. */
  let plan: PageIntegrationPlan | undefined

  const run = (request: PageIntegrationRequest): PageIntegrationAnswer => {
    const started = cpuNow()
    const kept = request.specs ? new Int32Array(request.specs) : specsByUrl.get(request.url)
    const specs = kept && askedLast(specsByUrl, request.url, kept)
    if (!specs)
      return {
        protocol: PAGE_INTEGRATION_PROTOCOL,
        id: request.id,
        ok: false,
        url: request.url,
        code: 'PAGE_INTEGRATION_UNKNOWN',
        message: 'PAGE_INTEGRATION_UNKNOWN',
      }
    const records = (specs.length / PAGE_SPEC_STRIDE) | 0
    if (!plan || plan.pages.length < records) plan = createPageIntegrationPlan(records)
    planPageIntegration(specs, request.words, plan)
    const slices = plan.slices.slice(0, plan.count * PAGE_SLICE_STRIDE),
      pages = plan.pages.slice(0, plan.pageCount)
    return {
      protocol: PAGE_INTEGRATION_PROTOCOL,
      id: request.id,
      ok: true,
      url: request.url,
      slices: slices.buffer as ArrayBuffer,
      count: plan.count,
      pages: pages.buffer as ArrayBuffer,
      pageCount: plan.pageCount,
      taskMs: msSince(started),
    }
  }

  /** Buffers an answer yields to its recipient, in the order the message carries them. */
  const transferOf = (answer: PageIntegrationAnswer) =>
    answer.ok ? [answer.slices, answer.pages] : []

  return {
    run,
    transferOf,
    /** Whether the card of `url` is kept: an arrival of it needs none. */
    knows: (url: string) => specsByUrl.has(url),
    /** Lets go of every card: the page's last session closed. */
    forget: () => specsByUrl.clear(),
  }
}
