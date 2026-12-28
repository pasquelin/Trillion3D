import type { MatrixElements } from '../../session/host/matrixElements.ts'
import type { BlendCopy } from '../../geometry/cluster/blendCopyContract.ts'
import { createBlendCopyRecord } from '../../geometry/cluster/blendCopyRecord.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import { createWebgpuPageTracking } from '../../geometry/rows/page/pageTracking.ts'
import { collectClusterPages } from '../../geometry/selection/collect.ts'
import { WORLD_FIELD_RULES } from '../../../../sdk-core/src/contracts/worldFieldOptions.ts'
import { resolveSetting } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { distanceFieldMeshes } from '../../lighting/distanceField/fieldsLoad.ts'
import { indexPagesByUrl } from '../../geometry/selection/requests.ts'
import type { WebgpuDiagnostics } from './setup.ts'
import { withWorldRoot } from './worldRoot.ts'
import { rootCoverOf } from './rootCover.ts'
import { rootBlends } from '../../geometry/selection/collectBlend.ts'
import { boxUnionBox } from '../../../../math/src/geometry/box.ts'
import type { PageRec } from '../../geometry/selection/types.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'

/** The catalogue's pages, its blended copies (`pagedBlendCopiesOf`), its request index and its root
 *  cover. */
export function setupPages(context: EngineContext, diag: WebgpuDiagnostics) {
  const { source, draws, metadata, indices } = context
  // The world's HLOD actors beside the scene's pages, the cut's last roots, when the scene streams them
  // (`../../geometry/hlod/worldRecords.ts`).
  const scene = collectClusterPages(source, draws, metadata, indices, {
    allowMissing: true,
    distanceFieldMeshes: () => distanceFieldMeshes(context.distanceFields),
    runtimeDistanceFields: !!resolveSetting(
      WORLD_FIELD_RULES.runtimeMeshFields,
      context.runtimeMeshFields,
    ),
    // A source with a page no visibility identifier addresses is left out by name, and the open
    // goes on with the others: reported, never thrown (`unaddressedPage`).
    refused: (error) => diag.diagnosticFailure('unaddressed-page-refused', error),
  })
  const collected = withWorldRoot(scene, context)
  const { worn = [], ...held } = collected,
    { roots, allPages, requests } = held
  const pagedBlendCopies = new Map<MatrixElements, BlendCopy[]>()
  const blendCopies = pagedBlendCopiesOf([...roots, ...worn], pagedBlendCopies).sort(byRenderOrder)
  // Request rank → address, posted once for the scene's life: the delta the host receives after the
  // render carries only integers, and it is this table that translates them.
  const requestUrls = [...requests.keys()]
  const tracking = createWebgpuPageTracking(allPages)
  diag.traceDiagnostic('page-catalog', 'Stable WebGPU page catalogue', {
    count: tracking.pageCatalog.length,
    urls: tracking.pageCatalog,
  })
  return {
    ...held,
    blendCopies,
    pagedBlendCopies,
    requestUrls,
    tracking,
    ...rootCoverOf(roots, tracking),
  }
}

/** Draw order of the forward copies: their source's rank. */
export const byRenderOrder = (a: BlendCopy, b: BlendCopy) => a.renderOrder - b.renderOrder

/** Transparent pages share selection/residency with opaque pages, but retain one forward draw
 *  per placement (all back faces, then all front faces), keyed by the world of the root that
 *  places its pages: the source mesh's own, or one row of its instance buffer — one per blended
 *  surface of the roots mixing them on one world (`rootBlends`, a world's actors), however many
 *  wear it. The copies of `roots` not made yet — `held` names those that are, by world — are
 *  returned and held. */
export function pagedBlendCopiesOf(
  roots: SetupPages['roots'],
  held: Map<MatrixElements, BlendCopy[]>,
) {
  const made: BlendCopy[] = [],
    /** The copies made here of each world, by the surface they wear. */
    worn = new Map<MatrixElements, Map<PageSurface, BlendCopy>>()
  for (const root of roots) {
    const { world, pages, mixed } = root
    if (!rootBlends(root)) continue
    let own = worn.get(world)
    // A world whose copies an earlier call made has them all.
    if (!own && held.has(world)) continue
    if (!own) {
      worn.set(world, (own = new Map()))
      held.set(world, [])
    }
    let last: PageSurface | undefined
    // Each blended surface's first page stands for its copy: a blended root has one.
    for (const rec of pages) {
      if (!rec.transparent || rec.material === last) continue
      last = rec.material
      const known = own.get(last)
      if (known) coverRoot(known, root)
      else {
        const copy = copyOf(root, rec)
        own.set(last, copy)
        held.get(world)!.push(copy)
        made.push(copy)
      }
      if (!mixed) break
    }
  }
  return made
}

/** The copy that draws the pages of `root` wearing what its page `rec` wears. */
function copyOf(root: SetupPages['roots'][number], rec: PageRec) {
  const { world, placement } = root,
    copy = createBlendCopyRecord(rec.drawSource, rec.renderOrder, world, rec.material, placement)
  // The compiler writes a geometry page for every cluster of a primitive, or for none.
  copy.pageFlags = rec.geometryPage?.flags
  // The box its pages lie in at rest: the frustum and the water rectangle read it in place of
  // the source geometry's, which no coarse or quantized page keeps to. A deforming root's pages
  // leave it.
  if (!root.deformation) copy.localBox = root.localBox
  return copy
}

/** `copy`'s box made to hold `root`'s pages too: its first root's box is only read, so the box of
 *  several is its own. */
function coverRoot(copy: BlendCopy, { localBox: box }: SetupPages['roots'][number]) {
  const held = copy.localBox
  if (!box || !held || held === box) return
  copy.localBox = held.slice()
  boxUnionBox(copy.localBox, 0, box)
}

type SetupPages = ReturnType<typeof collectClusterPages>

/** The setup's fields of the catalogue's tracking, root cover and root pages. */
export function bootstrapFields(pages: ReturnType<typeof setupPages>) {
  const { tracking, bootstrap, coverUrls, rootUrls, bootstrapKey, requests } = pages
  // `byUrl` is indexed by REQUEST key: the streaming bundle when the cache publishes one, the cluster
  // object otherwise. One request therefore hands bytes to every cluster that shares it. The GPU page
  // cache stays keyed by pool address (`pageAddress`), the granularity it uploads and pins.
  const byUrl = indexPagesByUrl(pages.allPages)
  return { tracking, bootstrap, coverUrls, rootUrls, bootstrapKey, byUrl, requests }
}
