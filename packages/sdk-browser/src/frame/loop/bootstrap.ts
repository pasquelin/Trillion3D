import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { cpuNow, msSince } from '../../diagnostic/time/stopwatch.ts'
import { pageRequestUrl } from '../../geometry/selection/requests.ts'
import type { PageRec } from '../../geometry/selection/types.ts'
import { pageAddress } from '../../geometry/rows/page/pageSlots.ts'
import type { GpuPageCache } from '../../geometry/pages/pool/pages.ts'
import { forWantOfPlace } from '../../geometry/pages/pool/noPlace.ts'
import type { WebgpuDiagnosticChannel } from '../../diagnostic/events/frameEvents.ts'
import type { WebgpuPageTracking } from '../../geometry/rows/page/pageTracking.ts'

type BootstrapOptions = {
  pages: PageRec[]
  getSlots: () => number
  tracking: WebgpuPageTracking
  signal?: AbortSignal
  readPage?: (url: string) => Promise<Uint32Array>
  acceptPage: (url: string, data: Uint32Array) => void
  getCache: () => GpuPageCache | undefined
  getFrame: () => number
  isLost: () => boolean
  hasBytes: (page: PageRec) => boolean
  /** The cover's pages that could not be read or loaded, and the first failure: they leave the
   *  cover, said by name — the opening goes on without them. */
  leaveOut: (pages: readonly PageRec[], cause: unknown) => void
  /** The cover's pages the pool found no place for at open (`forWantOfPlace`): no failure for good,
   *  they stay in the cover, missing, loaded as room comes. */
  lack: (pages: readonly PageRec[]) => void
  engineDiagnostic: WebgpuDiagnosticChannel['engineDiagnostic']
  traceDiagnostic: WebgpuDiagnosticChannel['traceDiagnostic']
  diagnosticFailure: WebgpuDiagnosticChannel['diagnosticFailure']
}

/**
 * Pins the fallback cover before the first WebGPU image is rendered: every root page the scene
 * holds, read and loaded at open. A page that cannot be — its read given up, its bytes let go with
 * its geometry meanwhile (`HELD_PAGE_RELEASED`), its load refused — is dropped from what the
 * opening waits for, its failure said (`coverage-bootstrap-failed`) and its geometry left out
 * (`leaveOut`): the cover is ready with the rest, one geometry never fails the session. One the
 * pool found no place for is no failure: dropped from what the opening waits for, it stays in the
 * cover, loaded as room comes (`lack`). A stop — the session closed, the device lost — still fails
 * it.
 */
export function createWebgpuBootstrap(options: BootstrapOptions) {
  const { pages, readPage, hasBytes, diagnosticFailure } = options
  let ready = false,
    loading: Promise<void> | undefined
  const ensure = async () => {
    if (ready) return
    if (loading) return loading
    if (pages.some((page) => !hasBytes(page)) && !readPage) return
    loading = loadCover(options, () => {
      ready = true
    })
      .catch((error) => {
        diagnosticFailure('coverage-bootstrap-failed', error)
        throw error
      })
      .finally(() => {
        loading = undefined
      })
    return loading
  }
  return joined({
    ensure,
    get ready() {
      return ready
    },
  })
}

/** The cover read, uploaded and pinned, `onReady` told before the diagnostics say so. */
async function loadCover(options: BootstrapOptions, onReady: () => void) {
  const { pages, getSlots, tracking, getFrame, engineDiagnostic, traceDiagnostic } = options
  const started = cpuNow()
  engineDiagnostic('coverage-bootstrap-start', 'Loading the full emergency cover', {
    version: 1,
    pages: pages.length,
    slots: getSlots(),
  })
  traceDiagnostic('coverage-bootstrap-start', 'Loading the full emergency cover', () => ({
    frame: getFrame(),
    pages: pages.length,
    pageIds: tracking.pageRefs(pages.map(pageAddress)),
    slots: getSlots(),
    queueWaitMs: 0,
  }))
  const left = new Map<PageRec, unknown>(),
    placeless: PageRec[] = []
  await readMissing(options, left)
  await pinCover(options, left, placeless)
  if (left.size) leaveOut(options, left)
  if (placeless.length) options.lack(placeless)
  onReady()
  engineDiagnostic('coverage-bootstrap-ready', 'Full cover available on the GPU', {
    version: 1,
    pages: pages.length,
    slots: getSlots(),
  })
  traceDiagnostic('coverage-bootstrap-ready', 'Full cover available on the GPU', () => ({
    frame: getFrame(),
    pages: pages.length,
    bootstrap: tracking.traceSet('bootstrap', pages.map(pageAddress)),
    slots: getSlots(),
    durationMs: msSince(started),
    loaded: tracking.traceRecs('bootstrap.loaded', pages),
    wanted: tracking.traceRecs('bootstrap.wanted', pages),
  }))
}

/** Throws when the bootstrap must stop: the session closed, the device lost. */
function stopped({ signal, isLost }: BootstrapOptions) {
  signal?.throwIfAborted()
  if (isLost()) throw new Error('WEBGPU_LOST')
}

/** The cover pages without their bytes read, eight at a time: one whose read fails joins `left`
 *  with its failure; a stop is thrown. */
async function readMissing(options: BootstrapOptions, left: Map<PageRec, unknown>) {
  const { pages, readPage, acceptPage, hasBytes } = options
  let next = 0
  const workers = Array.from({ length: Math.min(8, pages.length) }, async () => {
    while (next < pages.length) {
      const page = pages[next++]
      stopped(options)
      if (hasBytes(page)) continue
      const key = pageRequestUrl(page)
      const data = await readPage!(key).catch((cause: unknown) => void left.set(page, cause))
      stopped(options)
      if (data) acceptPage(key, data)
    }
  })
  const results = await Promise.allSettled(workers)
  const failed = results.find((result) => result.status === 'rejected')
  if (failed?.status === 'rejected') throw failed.reason
}

/**
 * Every cover page read is asked for at once, then awaited in order: a page whose bytes the cache
 * must still read starts that read immediately instead of waiting for the previous page's round
 * trip, and the cache's own queue keeps the uploads in order and bounded. One whose load fails
 * joins `left`, one the pool found no place for `placeless` (`forWantOfPlace`); a stop is thrown.
 */
async function pinCover(
  options: BootstrapOptions,
  left: Map<PageRec, unknown>,
  placeless: PageRec[],
) {
  const { pages, signal, getCache } = options
  const loads = pages.map((page) => {
    if (left.has(page)) return undefined
    const job = getCache()!.load(pageAddress(page), signal, true)
    job.catch(() => {})
    return job
  })
  for (let i = 0; i < pages.length; i++) {
    stopped(options)
    // Held on arrival, inside the cache's queue: a resize queued meanwhile cannot evict it.
    await loads[i]?.catch((cause: unknown) => {
      stopped(options)
      if (forWantOfPlace(cause)) placeless.push(pages[i])
      else left.set(pages[i], cause)
    })
  }
}

/** The pages `left` holds leave the cover: the first failure said as the engine's
 *  (`coverage-bootstrap-failed`, its stack and cause kept), and handed on with them. */
function leaveOut(options: BootstrapOptions, left: ReadonlyMap<PageRec, unknown>) {
  const [cause] = left.values()
  options.diagnosticFailure('coverage-bootstrap-failed', cause)
  options.leaveOut([...left.keys()], cause)
}
