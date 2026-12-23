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
import type { PageSurface } from '../pages/surface.ts'
import { IDENTITY_WORLD } from '../../session/host/matrixElements.ts'
import { BOX_VALUES, boxUnionBox } from '../../../../math/src/geometry/box.ts'
import { entryOf } from '../../../../math/src/sequence/counts.ts'
import type { LateActor } from '../dag/types.ts'
import type { WorldActorDag, WorldDag } from './worldHlod.ts'
import { CELL_CLUSTER } from '../../../../sdk-core/src/manifest/worldRootsCell.ts'
import type { PlacementRows } from '../../placement/rows/rows.ts'
import { placementsOf } from '../../placement/roots/roots.ts'
import { surfaceBlends } from '../selection/collectBlend.ts'
import { castsFrosted, showsInImprints } from '../../materials/surface/transparentShadow.ts'
import { linkBundleDependencies } from '../selection/bundleDependencies.ts'

/** A paged record reads its vertices from its page: it holds no host attribute. */
const PAGED: PageRec['attributes'] = {}

type WorldPage = ReturnType<WorldDag['pagesOf']>[number]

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
    // One flat string: a template's holds every piece it was glued from.
    clusterId: ['world-roots', cell, rank].join(':'),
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
 * pages wear no surface yet. The roots of one actor share its records and its hierarchy: a
 * placement more adds roots, never a record. Rows a growth adds are cloned from them
 * (`../../placement/growth/growth.ts`).
 */
export function worldSelectionRoots(
  dag: WorldDag,
  surfaces: readonly PageSurface[],
  order: number,
  pose?: PlacementRows,
): (ClusterRoot<PageRec> & Pick<WorldActorDag, 'hlod'>)[] {
  if (!surfaces.length) return []
  // One world a placement, its actors' all: their blended pages are drawn by one copy a surface,
  // kept by it (`pagedBlendCopiesOf`).
  const placed = placementsOf(pose && { placements: pose }, () => ({ ...IDENTITY_WORLD }))
  return dag.actors.flatMap((actor) => {
    const shared = actorShared(dag, actor, surfaces, order)
    return placed.map((placement) => ({ ...shared, ...placement }))
  })
}

/** The records of the actor `hlod`, worn in `surfaces` (each actor's flattened material, by the rank
 *  its clusters name), each listing the bundles its own is installed after —
 *  `BUNDLE_DEPENDENCY_UNRECORDED` for a page wearing a surface whose bundle lists one where no
 *  cluster wears any, a page never read (`linkBundleDependencies`) —, and the group of `structure`
 *  that replaces it. */
function actorRecords(
  dag: WorldDag,
  hlod: WorldActorDag['hlod'],
  structure: WorldActorDag['structure'],
  surfaces: readonly PageSurface[],
  order: number,
) {
  const { bundles, clusters } = dag.recordsOf(hlod.cell)
  const pages = dag.pagesOf(hlod).map((page, rank) => {
    const surface = surfaces[page.material]
    // No surface: a record without a page, worn as any other only to stay a record.
    const worn = surface ? page : { ...page, url: '' },
      owner = structure?.owners?.[rank] ?? -1
    return worldRecord(worn, hlod.cell, rank, surface ?? surfaces[0], order, owner)
  })
  // Each page after the bundles its own lists, in the cook's order.
  linkBundleDependencies(
    bundles,
    pages,
    (rank) => clusters.words[CELL_CLUSTER.words * rank + CELL_CLUSTER.bundle],
  )
  return pages
}

/** What the roots of one actor share: its records (`actorRecords`), its group structure and culling
 *  hierarchy over them. One whose cell's head is not in (`LateActor`) has records without a page
 *  (`blankPages`), till it lands (`lateRecords`, `../../frame/prepare/lateActors.ts`). */
function actorShared(
  dag: WorldDag,
  { hlod, structure, culling, clusters, content }: WorldActorDag,
  surfaces: readonly PageSurface[],
  order: number,
) {
  if (hlod.late) {
    // Made for these roots alone: another session's have pages of their own.
    const own = { ...hlod, late: { ...hlod.late, made: undefined } as LateActor },
      shape = { localBox: content, boxes: true, hlod: own }
    if (!dag.headIn!(hlod.cell))
      return { pages: blankPages(clusters, surfaces[0], order), ...shape }
    const { made, ...arrived } = lateRecords(dag, own, surfaces, order)
    own.late.made = made
    return { ...arrived, ...shape }
  }
  const pages = actorRecords(dag, hlod, structure, surfaces, order)
  return {
    pages,
    ...mixedOf(pages),
    structure,
    culling,
    // The local box: the root node's of the cook's hierarchy, as a primitive's.
    localBox: culling!.nodes.subarray(0, BOX_VALUES),
    boxes: true,
    hlod,
  }
}

/** Opaque and blended pages both, when a section wears a blended material (`rootBlends`). */
const mixedOf = (pages: readonly PageRec[]) => ({
  mixed: pages.some((page) => page.transparent) || undefined,
})

/** A record that names no page, worn in `surface`, drawn at `order` among the draws. */
const blankRecord = (surface: PageSurface, order: number): PageRec => ({
  ...{ id: 0, url: '', clusterId: 'world-roots:late', triangles: 0, indexBytes: 0 },
  ...{ min: [0, 0, 0], max: [0, 0, 0], sphere: [0, 0, 0, 0], role: 'coarse', level: 0 },
  ...{ lodError: 0, parentError: null, parentSphere: null, group: null, depthLayer: 0 },
  ...{ attributes: PAGED, material: surface, transparent: false, renderOrder: order },
})

/** The `count` records of an actor whose cell's head is not in: one record without a page for them
 *  all, worn in `surface` only to stay a record. */
export const blankPages = (count: number, surface: PageSurface, order: number) =>
  new Array<PageRec>(count).fill(blankRecord(surface, order))

/** What the records of `hlod`'s cell, its head in, give its roots: their pages, whether they mix
 *  blended ones, and what the cut reads of them (`LateActor`), from which the actor may take its
 *  slots. */
export function lateRecords(
  dag: WorldDag,
  hlod: WorldActorDag['hlod'],
  surfaces: readonly PageSurface[],
  order: number,
) {
  const made = dag.shapeOf!(hlod.cell),
    pages = actorRecords(dag, hlod, made.structure, surfaces, order)
  return { pages, ...mixedOf(pages), made }
}

/** Per surfaces of a world, a record without a page wearing each. */
const wardrobes = new WeakMap<readonly PageSurface[], PageRec[]>()

/**
 * What the actors of `placed` whose records are late will wear, one root per world they stand in and
 * a record without a page per surface: never a root of the cut. The session's textures, its classes
 * and its transparent copies are made for them at the open, as they are for the actors in: a head
 * that lands brings no surface the session does not hold.
 */
export function wornRoots(
  placed: readonly ClusterRoot<PageRec>[],
  surfaces: readonly PageSurface[],
): ClusterRoot<PageRec>[] {
  const worn = new Map<object, ClusterRoot<PageRec>>()
  for (const root of placed) {
    if (!root.hlod?.late) continue
    const known = worn.get(root.world)
    if (known) boxUnionBox(known.localBox!, 0, root.localBox!)
    else {
      const { world, placement, pages } = root,
        own = entryOf(wardrobes, surfaces, () =>
          surfaces.map((surface) => ({
            ...blankRecord(surface, pages[0]?.renderOrder ?? 0),
            transparent: surfaceBlends(surface),
          })),
        )
      worn.set(world, {
        world,
        placement,
        pages: own,
        localBox: root.localBox!.slice(),
        ...mixedOf(own),
      })
    }
  }
  return [...worn.values()]
}
