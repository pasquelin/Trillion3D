/**
 * THE WORLD'S HLOD ACTORS AS THE CUT'S PAGE RECORDS.
 *
 * The world's HLOD 1 to 3 (`worldHlod.ts`) is, per HLOD cell, one actor built into its own DAG.
 * Each is a root of the cut like an object's — one per placement of its model —, and its pages are
 * records like a primitive's (`../selection/collectRecords.ts`), so the one cut chooses them, the
 * one pool holds them and the one raster draws them: each a geometry page in world space
 * (`world-roots.bin`, named by `worldRootPages.ts`, read through `worldRuns.ts`), worn in the
 * flattened material of its actor (`material`): the scene's own surface built from the material
 * table (`../../scene/host/prepared/materials.ts`), its atlas textures streamed as any texture, at
 * the texture coordinates the cook unwrapped (`hlod/flatten`). Each record names its HLOD layer,
 * which the HLOD view paints (`../selection/diagnostic.ts`). No mesh of the scene draws an actor:
 * its records name no draw source, and none of its pages follows a node's visibility. A page of an
 * actor built into a cluster DAG names vertices of the pages its bundle is installed after, as a
 * primitive's does: its records list them, and name the group that replaces them, as a primitive's
 * records do (`../selection/bundleDependencies.ts`, `../selection/pageParents.ts`), so the pool
 * installs it after them, its install pass finds the vertices it names there, and the streaming
 * keeps its parents while it stays.
 */
import type { PageRec, ClusterRoot } from '../selection/types.ts'
import type { DagRoot } from '../dag/types.ts'
import type { PageSurface } from '../pages/surface.ts'
import { IDENTITY_WORLD } from '../../session/host/matrixElements.ts'
import { BOX_VALUES } from '../../../../math/src/geometry/box.ts'
import type { WorldActorDag, WorldDag } from './worldHlod.ts'
import type { PlacementRows } from '../../placement/rows/rows.ts'
import { placementsOf } from '../../placement/roots/roots.ts'
import { surfaceBlends } from '../selection/collectBlend.ts'
import { castsFrosted, showsInImprints } from '../../materials/surface/transparentShadow.ts'
import { linkBundleDependencies } from '../selection/bundleDependencies.ts'

/** A paged record reads its vertices from its page: it holds no host attribute. */
const PAGED: PageRec['attributes'] = {}

type WorldPage = WorldActorDag['pages'][number]

/** The record of cluster `rank` of cell `cell`'s actor, worn in `surface`, the group `owner`
 *  replacing it in its DAG's structure (-1: none, a root). */
function worldRecord(
  page: WorldPage,
  cell: number,
  rank: number,
  surface: PageSurface,
  order: number,
  owner: number,
): PageRec {
  const facts = page.url && page.page
  return {
    id: rank,
    url: facts ? page.url : '',
    clusterId: `world-roots:${cell}:${rank}`,
    // Without a page it draws none.
    triangles: facts ? page.triangles : 0,
    indexBytes: facts ? facts.bytes : 0,
    ...(facts && {
      geometryPage: {
        url: page.url,
        sha256: '',
        bytes: facts.bytes,
        residentBytes: facts.residentBytes,
        residentOffset: facts.residentOffset,
        vertexCount: facts.vertexCount,
        indexCount: facts.indexCount,
        flags: facts.flags,
        uncompressedBytes: facts.uncompressedBytes,
      },
    }),
    min: page.min,
    max: page.max,
    role: 'coarse',
    level: page.level,
    hlodLayer: page.layer,
    lodError: page.lodError,
    sphere: page.sphere,
    parentError: page.parentError,
    parentSphere: page.parentSphere,
    // As a primitive's record: the residency holds the pages of the group's outputs, its parents,
    // while it is started or resident (`../selection/pageParents.ts`).
    group: owner < 0 ? null : owner,
    // The streaming page it lies in, the unit the residency streams (`PageRec.streamUrl`).
    ...(facts && page.stream && { streamUrl: page.stream.url, streamOffset: page.stream.offset }),
    // A page of the root page its cell holds joins the cover with the cell, never at open
    // (`PageRec.holder`, `worldRootPages.ts`).
    ...(page.holder !== undefined && { holder: page.holder }),
    depthLayer: 0,
    attributes: PAGED,
    material: surface,
    // Blended as the surface it wears is: a merged layer's section wearing a blended or
    // transmissive material of the scene is drawn by the transparent pass, as any
    // translucent section (`ClusterRoot.mixed`); a flattened material is opaque. A cutout is tested
    // as any opaque page's (`geometry/rows/surfaceRow.ts`, `FLAG_MASK`).
    transparent: surfaceBlends(surface),
    frosted: castsFrosted(surface),
    carded: showsInImprints(surface),
    renderOrder: order,
  }
}

/**
 * The cut's roots of the world's actors `dag`: one per actor and row of `pose` — a placement of its
 * model at its own world, parked while its row is, as a mesh source's rows place it —, or one per
 * actor at the identity without it, all of them ranked `order` among the draws; none when their
 * pages wear no surface yet. The roots of one actor share its records, its hierarchy and its held
 * pages: a placement more adds roots, never a record. Rows a growth adds are cloned from them
 * (`../../placement/growth/growth.ts`).
 */
export function worldSelectionRoots(
  dag: WorldDag,
  surfaces: readonly PageSurface[],
  order: number,
  pose?: PlacementRows,
): (ClusterRoot<PageRec> & WorldHeld)[] {
  if (!surfaces.length) return []
  return dag.actors.flatMap((actor) => {
    const shared = actorShared(actor, surfaces, order)
    // Each root a world of its own, by which its blended copies are kept (`pagedBlendCopiesOf`).
    const placed = placementsOf(pose && { placements: pose }, () => ({ ...IDENTITY_WORLD }))
    return placed.map((placement) => ({
      ...shared,
      ...placement,
      worldBox: shared.localBox.slice(),
    }))
  })
}

/** What the roots of one actor share: its records worn in `surfaces` (each actor's flattened
 *  material, by the rank its clusters name), each listing the bundles its own is installed after
 *  — `BUNDLE_DEPENDENCY_UNRECORDED` for a page wearing a surface whose bundle lists one where no
 *  cluster wears any, a page never read (`linkBundleDependencies`) —, its group structure and
 *  culling hierarchy over them, and the pages its cell holds. */
function actorShared(actor: WorldActorDag, surfaces: readonly PageSurface[], order: number) {
  const { hlod, structure, culling } = actor,
    owners = structure?.owners
  const pages = actor.pages.map((page, rank) => {
    const surface = surfaces[page.material]
    // No surface: a record without a page, worn as any other only to stay a record.
    const worn = surface ? page : { ...page, url: '' }
    return worldRecord(worn, hlod.cell, rank, surface ?? surfaces[0], order, owners?.[rank] ?? -1)
  })
  // Each page after the bundles its own lists, in the cook's order.
  linkBundleDependencies(actor.bundles, pages, (rank) => actor.bundleOf[rank])
  // The pages each root page holds for its HLOD cell, those with a page alone: a record without
  // one is not a page, never held nor covered.
  const held = new Map<number, PageRec[]>()
  for (const [bundle, ranks] of actor.held) {
    const own = ranks.map((rank) => pages[rank]).filter((page) => page.url)
    if (own.length) held.set(bundle, own)
  }
  return {
    pages,
    // Opaque and blended pages both, when a section wears a blended material (`rootBlends`).
    ...(pages.some((page) => page.transparent) && { mixed: true }),
    structure,
    culling,
    // The local box: the root node's of the cook's hierarchy, as a primitive's; its world box its own.
    localBox: culling.nodes.slice(0, BOX_VALUES),
    boxes: true,
    hlod,
    held,
  }
}

/** An actor's root as the cut packs it: its HLOD cell, and the pages each bundle of the world's
 *  table holds for that cell, which join the cover with it. */
export type WorldHeld = {
  hlod: NonNullable<DagRoot['hlod']>
  held: ReadonlyMap<number, readonly PageRec[]>
}
