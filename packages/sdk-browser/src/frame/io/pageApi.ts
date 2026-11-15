import { acceptPageArray } from '../../geometry/selection/requests.ts'
import { applyArrivalPlan } from '../../geometry/integration/arrivalSpecs.ts'
import { indexSourceBytes } from './catalogue.ts'
import { pageAddress } from '../../geometry/rows/page/pageSlots.ts'
import type { ArrivalPlan } from '../../geometry/integration/host.ts'
import type { PageRec } from '../../geometry/selection/types.ts'
import type { WebgpuPagesCore } from '../backend/runtime.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'

/** Names to the rank journal every packed instance of `rec`: they all share its pool address. */
function touchInstances(
  clusters: Pick<WebgpuPagesCore['layout']['clusters'], 'instances' | 'touchPage'>,
  rec: PageRec,
) {
  clusters.instances.each(pageAddress(rec), clusters.touchPage)
}

/**
 * Takes the bytes of one request; each cluster it carries gets its own view at its own offset.
 *
 * The arrival plan — computed off the main thread — already carries those offsets and the page
 * ranks the request stirs, sorted: all that remains here is to post the views and name the pages
 * to the journal. With no plan, the same calculation is redone inline, to the same result.
 *
 * `affectsImage` says whether these clusters can change the image. When it says no, the bytes are
 * kept and the pages named to the journal, but neither the page epoch nor the resource revision
 * moves: a held frame stays held. Without it — the bootstrap cover — the arrival always counts.
 */
export function acceptPage(
  rt: WebgpuPagesCore,
  url: string,
  array: Uint32Array,
  plan?: ArrivalPlan,
  affectsImage?: (recs: readonly PageRec[]) => boolean,
) {
  const { run, diag } = rt,
    { clusters } = rt.layout,
    { byUrl, sourceBytes, tracking, bootstrapKey } = rt.setup
  run.deferredDrops.delete(url)
  const recs = byUrl.get(url)
  if (!recs) return
  // One request can carry a whole bundle: each cluster takes the view at its own offset, and that
  // view — not the bundle — is what the GPU cache uploads under the cluster key.
  const planned = applyArrivalPlan(recs, array, plan)
  if (!planned) acceptPageArray(recs, array)
  // The cache reads a cluster's bytes by its address, which twelve placements share: the table by
  // address is what yields them, whichever placement just received them.
  indexSourceBytes(recs, sourceBytes)
  // Bytes the image draws, queues, waits for or casts a shadow with have arrived: the list of pages
  // still waited for is no longer the previous one, and the next frame must read them.
  if (!affectsImage || affectsImage(recs)) {
    run.pageArrayEpoch++
    run.gate.resourcesChanged(CAUSE.pageLanded)
  }
  // Every instance of each record is named: one record serves all its primitive's placements, each
  // placement's packed page is named, and its share's cluster record and cut readiness follow the
  // share's first placement's (`geometry/dag/readiness.ts`).
  for (let i = 0; i < recs.length; i++) touchInstances(clusters, recs[i])
  // The sample is a function, not an object: its three sweeps of the cluster list — a packet holds
  // hundreds — run only if "trace" detail is requested. Built ahead, it cost those sweeps on every
  // arrived page, including when nobody was reading them.
  diag.traceDiagnostic('page-accepted', 'CPU page accepted for GPU residency', () => ({
    frame: run.frame,
    url,
    bytes: array.byteLength,
    clusters: recs.length,
    bootstrap: recs.some((rec) => bootstrapKey.holders[tracking.keyOf(rec)] > 0),
    wanted: recs.some((rec) => tracking.wanted.has(tracking.keyOf(rec))),
    pinned: recs.some((rec) => rt.gpu.cache?.isPinned(pageAddress(rec))),
  }))
}

/**
 * Releases one request, unless a cluster it carries is still held: part of the root cover, kept by
 * the image — asked for, drawn —, or held by the pool, whose GPU order alone says what no view uses
 * any more (`../../geometry/pages/pool/eviction.ts`). A held request waits (`deferredDrops`), asked again at
 * each pin step (`../../geometry/residency/pinUpdater.ts`) until none of its clusters is held. `again` is
 * such a question: it says nothing new when the answer is the same.
 *
 * A request of geometry pages is never released here: each page drawn from its slot holds its
 * bytes there, so the CPU cache letting its copy go takes nothing from the pool, whose own order
 * evicts it for room — a view that turns back finds it resident.
 */
export function dropPage(rt: WebgpuPagesCore, url: string, again = false) {
  const { run, gpu, diag } = rt,
    { clusters } = rt.layout,
    { byUrl, sourceBytes, tracking, bootstrapKey } = rt.setup
  const recs = byUrl.get(url)
  if (!recs || recs.every((rec) => rec.geometryPage)) return
  // A request is kept whole: dropping it would take away every cluster it carries, so one held
  // cluster is enough to defer the drop.
  if (recs.some((rec) => bootstrapKey.holders[tracking.keyOf(rec)] > 0)) {
    diag.traceDiagnostic(
      'page-drop-deferred',
      'Bootstrap page drop ignored to preserve coverage',
      () => ({ frame: run.frame, url, reason: 'bootstrap-pinned' }),
    )
    return
  }
  const kept = recs.some((rec) => tracking.keep.has(tracking.keyOf(rec))),
    pooled = recs.some((rec) => !!gpu.cache?.holds(pageAddress(rec)))
  if (kept || pooled) {
    if (again) return
    run.deferredDrops.add(url)
    diag.traceDiagnostic(
      'page-drop-deferred',
      'Page drop deferred during the coverage transition',
      () => ({
        frame: run.frame,
        url,
        reason: kept ? 'kept' : 'pooled',
        kept,
        pooled,
        deferred: [...run.deferredDrops],
      }),
    )
    return
  }
  run.deferredDrops.delete(url)
  run.pageArrayEpoch++
  run.gate.resourcesChanged(CAUSE.pageDropped)
  for (let i = 0; i < recs.length; i++) {
    const rec = recs[i]
    rec.array = undefined
    rec.indexBytes = rec.triangles * 12
    // A cluster's bytes are what make it drawable the same way as its cache slot: the page is named
    // AFTER the drop, so what rereads it does read the page without bytes — every instance of it.
    touchInstances(clusters, rec)
    const address = pageAddress(rec)
    sourceBytes.delete(address)
    gpu.cache?.unload(address)
  }
  diag.traceDiagnostic('page-dropped', 'CPU/GPU page released', () => ({
    frame: run.frame,
    url,
    clusters: recs.length,
    reason: 'host-request',
    deferred: false,
  }))
}
