/**
 * THE CATALOGUE AT A COMPACTION (`compactSession.ts`). Until then a record let go for good
 * (`PageRec.left`) stays listed — under its request (`setup.byUrl`), among the catalogue's records
 * (`setup.allPages`), maybe as its address's row of the cover's list (`setup.bootstrap`) —, as any
 * other; the cut packed without its root, it leaves them all:
 * - a request none of whose records stays is dropped as any drop drops one (`dropPage`), its guards,
 *   its epoch and its gate with it, while its list still stands — unless a record that stays, of
 *   whatever request, reads its address (`pageAddress`: a geometry page holds clusters of several
 *   requests): those bytes are its. One whose drop waits (`deferredDrops`) keeps its list until the
 *   pin step drops it;
 * - the lists are made again over the records that stay, by the open's own rule
 *   (`indexPagesByUrl`), and what was made of them is made again: the arrival specs, which name the
 *   page ranks the compaction renumbered (`requestsRevision`), and the imprints the integration's
 *   runners keep of them (`forgetPageIntegrationImprints`);
 * - the cover's list names an address by a record that stays where one does;
 * - the float pool gives back the blocks of the geometries no record that stays reads, nor a
 *   transparent copy the session holds, nor a result block of the deformation (`VertexPool.release`):
 *   their room is the next source's. A root let go after its cut was made stays in it until the
 *   next compaction, its records already gone: its block still deforms that geometry.
 * O(records + requests + blocks), once a compaction.
 */
import type { WebgpuPagesCore } from '../../frame/backend/runtime.ts'
import type { PageRec } from '../../geometry/selection/types.ts'
import { pageAddress } from '../../geometry/rows/page/pageSlots.ts'
import { indexPagesByUrl } from '../../geometry/selection/requests.ts'
import { dropPage } from '../../frame/io/pageApi.ts'
import { forgetPageIntegrationImprints } from '../../geometry/integration/host.ts'
import { partitionBy } from '../../../../math/src/select.ts'

/** The catalogue `rt` holds leaves the records let go for good (see the module's note). */
export function compactCatalogue(rt: WebgpuPagesCore) {
  const { setup } = rt
  // The catalogue's records: those that stay, in their order, the same list.
  const stay = setup.allPages,
    byAddress = new Map<string, PageRec>()
  stay.length = partitionBy(stay, stay.length, (rec) => !rec.left)
  for (const rec of stay) if (!byAddress.has(pageAddress(rec))) byAddress.set(pageAddress(rec), rec)
  // The requests none of whose records stays, dropped while their lists stand.
  const waiting = new Map<string, PageRec[]>()
  for (const [url, recs] of setup.byUrl) {
    if (recs.some((rec) => !rec.left)) continue
    if (!recs.some((rec) => byAddress.has(pageAddress(rec)))) dropPage(rt, url)
    if (rt.run.deferredDrops.has(url)) waiting.set(url, recs)
  }
  setup.byUrl.clear()
  indexPagesByUrl(stay, setup.byUrl)
  for (const [url, recs] of waiting) setup.byUrl.set(url, recs)
  const { bootstrap } = setup
  for (let k = 0; k < bootstrap.length; k++)
    if (bootstrap[k].left) bootstrap[k] = byAddress.get(pageAddress(bootstrap[k])) ?? bootstrap[k]
  setup.requestsRevision++
  forgetPageIntegrationImprints()
  releaseUnread(rt, stay)
}

/** The float pool's blocks of the geometries none of `stay` reads, nor a transparent copy of the
 *  session's — of an item that stays or still to join (`setup.blendCopies`) —, nor a result block
 *  the deformation still holds (`setup.deformationBlocks`), given back. */
function releaseUnread(rt: WebgpuPagesCore, stay: readonly PageRec[]) {
  const { vertexPool, geometryBlocks } = rt.vis
  if (!vertexPool) return
  const read = new Set<object>()
  for (const rec of stay) read.add(rec.attributes)
  for (const copy of rt.setup.blendCopies) read.add(copy.geometry.attributes)
  for (const block of rt.setup.deformationBlocks) if (block.pool) read.add(block.pool.attributes)
  for (const attributes of [...geometryBlocks.keys()])
    if (!read.has(attributes)) vertexPool.release(attributes)
}
