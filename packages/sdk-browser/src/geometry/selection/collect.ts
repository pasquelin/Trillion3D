import { fieldTreeOf } from '../../../../sdk-core/src/lighting/rayTracingDeformation.ts'
import type { ClusterManifest, Primitive } from '../../../../sdk-core/src/contracts/geometry.ts'
import { sourceSurface, type PageSurface } from '../pages/surface.ts'
import { spriteMark } from '../../visibility/shader/spriteWgsl.ts'
import {
  NO_DISTANCE_FIELD_ROOT,
  SHADOWLESS_ROOT,
  withCasting,
} from '../../visibility/shader/castingMark.ts'
import { primitiveFinder } from '../../scene/primitiveLookup.ts'
import { createPrimitiveTemplates } from './template.ts'
import { createPageRecords } from './collectRecords.ts'
import { indexPageRequests } from './requests.ts'
import { linkBundleDependencies } from './bundleDependencies.ts'
import { hostWorldPlacements } from '../../scene/host/world/placements.ts'
import type { PageRec, ClusterRoot } from './types.ts'
import { placementsOf, type Placed } from '../../placement/roots/roots.ts'
import type { DrawSource } from './drawSource.ts'
import { rowCasting, rowDrawDistance } from '../../placement/rows/rows.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { pagesBlend } from './collectBlend.ts'
import { holdTurnReach } from '../dag/placement/rootReach.ts'
import { unaddressedPage } from '../rows/page/pageSlots.ts'
/** One primitive drawn by pages: its source mesh, the surface it wears, its records and shape —
 *  shared by every placement. */
type Drawn = {
  source: DrawSource
  primitive: Primitive
  surface: PageSurface
  pages: PageRec[]
  shape: ReturnType<ReturnType<typeof createPrimitiveTemplates>['shapeOf']>
}

/** One root per placement of a primitive drawn by pages: its world and box, the primitive's
 *  nodes and links shared by all. */
function rootsOf(drawn: Drawn, placed: readonly Placed[], roots: ClusterRoot<PageRec>[]) {
  const { source, primitive, surface, pages, shape } = drawn,
    { structure, culling } = shape
  const sharedCulling = culling && { ...culling, links: shape.links }
  for (const { world, parked, placement } of placed) {
    // A row says its own distances; a node placed at its own world, its mesh's.
    const drawDistance = placement ? rowDrawDistance(placement) : source.drawDistance
    // An instance of an assembly placed at its own world: its node's group. A row's is read from
    // the row, its one owner (`rootParentOf`): the root holds no copy of it.
    const rootParent = placement ? undefined : source.rootParent
    const root: ClusterRoot<PageRec> = {
      world,
      mesh: primitive.mesh,
      primitive: primitive.primitive,
      ...(primitive.runtime
        ? {
            runtime: true,
            rayTracing: primitive.rayTracing,
            ...(primitive.doubleSided && { doubleSided: true }),
          }
        : {}),
      pages,
      // Nodes and their links are the primitive's, shared by all its placements.
      culling: sharedCulling,
      localBox: shape.local,
      structure,
      // Every record has the manifest's `min` and `max` (the page contract): none is checked.
      boxes: true,
      parked,
      placement,
      // The surface its placement wears (`worn`), which the surface atlas's imprints are captured with.
      worn: { surface },
      // How far its GPU deformation can move a vertex, measured by the compiler (#357).
      ...(primitive.deformation ? { deformation: primitive.deformation } : {}),
      ...(drawDistance ? { drawDistance } : {}),
      ...(rootParent ? { rootParent } : {}),
      // A row says how its placement casts; a node placed at its own world, its mesh.
      mark:
        withCasting(spriteMark(surface), placement ? rowCasting(placement) : source.casting) ||
        undefined,
    }
    // A sprite's quad turns past its bounds as far as its world's scale takes it: its reach from the
    // first.
    holdTurnReach(root)
    roots.push(root)
  }
}

/** What a collection fills: the roots and the records; the forward copies are the blended roots'
 *  (`pagedBlendCopiesOf`). The root cover is the roots' own (`rootCoverage`, `selection.ts`). */
export type Collected = {
  roots: ClusterRoot<PageRec>[]
  allPages: PageRec[]
}
/** Whether the pages of `draw`, whose mesh has a distance field where `fielded`, say so
 *  (`PageRec.distanceField`): a source that casts, and lets its field stand for it. */
export const carriesField = (draw: DrawSource, fielded: boolean) =>
  fielded && !(draw.casting & (SHADOWLESS_ROOT | NO_DISTANCE_FIELD_ROOT))

/** Whether a mesh cut at run time has a tree a field is built from (`fieldTreeOf`). */
const buildsField = ({ runtime, rayTracing }: Primitive) => !!runtime && !!fieldTreeOf(rayTracing)

/** An empty collection. */
export const collectedSink = (): Collected => ({
  roots: [],
  allPages: [],
})

/**
 * The collection of a scene's sources, one `add` each, placed where its node stands or at each row
 * that places it. `source` is the graph the nodes of the sources live in, whose world matrices the
 * engine reads in place. A source added later, to a session in place, runs the same function on
 * its own content (`addPlacements`).
 *
 * ONE record per primitive page (#1235), shared by every placement of a source object: its world,
 * its row and its packed rank are the layout's, never a field of it. A mesh has a distance-field
 * representation where it has a field and casts a dynamic shadow (its affecting the distance-field
 * lighting is the default, which no node turns off).
 */
export function createCollector(
  source: Object3D,
  metadata: ClusterManifest,
  indices: Map<string, Uint32Array>,
  options: {
    allowMissing?: boolean
    /** Leaves out a mesh placed by rows whose primitive is not read yet, mounted later (#751). */
    pendingPlaced?: boolean
    /** The compiled meshes that have a distance field now (`distanceFieldMeshes`), asked for each
     *  source: a model joined brings its own (`lighting/meshLight.ts`). Their pages carry
     *  `PageRec.distanceField` where their source casts a shadow. */
    distanceFieldMeshes?: () => ReadonlySet<number> | undefined
    /** Whether a mesh cut at run time that has a tree gets a field built for it (`runtimeMeshFields`): its pages carry the flag too. */
    runtimeDistanceFields?: boolean
  } = {},
) {
  const worlds = hostWorldPlacements(source)
  const primitiveOf = primitiveFinder(metadata.primitives)
  // One template per source object, shared by all its placements: the DAG shape, its error
  // bands and cluster identities depend on no world matrix.
  const templates = createPrimitiveTemplates(indices, options.allowMissing === true)
  let order = 0
  /** `draw`'s records and roots, into `into`; the primitive it draws, none when it is skipped. */
  const add = (draw: DrawSource, into: Collected) => {
    const primitive = primitiveOf({ meshes: draw.mesh, primitives: draw.primitives })
    if (!primitive && options.pendingPlaced && draw.rows) return undefined
    if (!primitive)
      throw new Error(`Missing primitive association: ${draw.mesh}/${draw.primitives ?? 0}`)
    // One root per placement: the node's pose, or each row that places the source (`placementsOf`).
    const placed = placementsOf({ placements: draw.rows ?? undefined }, () => worlds.of(draw.node!))
    // The surface record the source wears: this collection and everything it feeds hold it.
    const surface = sourceSurface(draw)
    const template = templates.pagesOf(primitive)
    const transparent = pagesBlend(primitive, surface)
    const shape = templates.shapeOf(primitive, template)
    const distanceField = carriesField(
      draw,
      !!options.distanceFieldMeshes?.()?.has(primitive.mesh) ||
        (!!options.runtimeDistanceFields && buildsField(primitive)),
    )
    const pages = createPageRecords(
      primitive,
      template,
      draw,
      surface,
      transparent,
      order,
      distanceField,
    )
    for (const rec of pages) into.allPages.push(rec)
    // One dependency list per object: every placement is installed after the same bundles.
    const streamOf = (index: number) => primitive.pages[index].stream
    linkBundleDependencies(primitive.streams?.pages, pages, streamOf)
    const drawn: Drawn = { source: draw, primitive, surface, pages, shape }
    rootsOf(drawn, placed, into.roots)
    order++
    return primitive
  }
  return { add, worlds, primitiveOf, forget: templates.forget }
}

/** The first of `into`'s records from `from` on that no visibility identifier addresses, said
 *  (`unaddressedPage`); none where every one is addressed. */
function firstUnaddressed(into: Collected, from: number) {
  for (let k = from; k < into.allPages.length; k++) {
    const why = unaddressedPage(into.allPages[k])
    if (why) return why
  }
  return undefined
}

/**
 * The records of `draws`, one source after another (`createCollector`). A source with a page no
 * visibility identifier addresses is left out whole, its records and its placements, and told to
 * `refused` by name: the open goes on without it, as a join is refused by it — where the page was
 * taken and its record's write threw at its first install. Not given `refused`, the collection
 * throws it.
 */
export function collectClusterPages(
  source: Object3D,
  draws: readonly DrawSource[],
  metadata: ClusterManifest,
  indices: Map<string, Uint32Array>,
  options: Parameters<typeof createCollector>[3] & { refused?: (error: Error) => void } = {},
) {
  const collector = createCollector(source, metadata, indices, options)
  const into = collectedSink()
  const { roots, allPages } = into
  for (const draw of draws) {
    const pages = allPages.length,
      placed = roots.length
    collector.add(draw, into)
    const why = firstUnaddressed(into, pages)
    if (!why) continue
    allPages.length = pages
    roots.length = placed
    const error = new Error(why)
    if (!options.refused) throw error
    options.refused(error)
  }
  const { worlds } = collector
  return {
    ...{ roots, allPages, worlds },
    collector,
    requests: indexPageRequests(allPages),
    prepared: metadata.primitives.reduce((n, p) => n + p.pages.length, 0),
  }
}
