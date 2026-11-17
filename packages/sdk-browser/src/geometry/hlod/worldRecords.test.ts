// The world HLOD as the cut's records: every cluster is a geometry page in world space worn in its
// actor's flattened surface, listing the bundles its own is installed after and naming the group
// that replaces it as a primitive's page does, a cluster whose actor has none a record without a
// page, and a world with no surface is not packed at all. On the cook's world fixture.
import test from 'node:test'
import assert from 'node:assert/strict'
import { worldBinary, worldRootsDag } from './worldRootsPages.fixture.ts'
import { inCullingOrder } from './worldCulling.fixture.ts'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { worldRootDag } from './worldHlod.ts'
import { worldRootPages } from './worldRootPages.ts'
import { worldSelectionRoots } from './worldRecords.ts'
import { sourceSurface } from '../pages/surface.ts'
import { drawSourceOf } from '../selection/drawSource.ts'
import { rootCoverOf } from '../../frame/prepare/rootCover.ts'
import { pageAddress } from '../rows/page/pageSlots.ts'
import { createWebgpuPageTracking } from '../rows/page/pageTracking.ts'
import { rootWorldBox } from '../selection/rootWorld.ts'
import { createPageParents } from '../selection/pageParents.ts'

/** The cook's world DAG, every cluster worn by actor 0. */
function dag() {
  const { clusters, groups, culling } = worldRootsDag()
  return worldRootDag({ clusters, groups, culling, ...worldBinary() }, worldRootPages)!
}

/** The surface actor 0 wears: a scene mesh's. */
const actorSurface = () => sourceSurface(drawSourceOf(G.triangleMesh(G.standardSurface())))

test("a world cluster is a geometry page worn in its actor's flattened surface", () => {
  const surface = actorSurface()
  const world = dag(),
    [root] = worldSelectionRoots(world, [surface], 7)
  assert.equal(root.pages.length, world.pages.length)
  root.pages.forEach((rec, rank) => {
    const page = world.pages[rank]
    assert.equal(rec.material, surface)
    assert.equal(rec.renderOrder, 7)
    assert.equal(rec.url, page.url)
    assert.equal(rec.geometryPage?.url, page.url, 'the pool reads it at its world address')
    assert.equal(rec.geometryPage?.bytes, page.page?.bytes)
    assert.equal(rec.parentError, page.parentError)
    assert.equal(rec.hlodLayer, 1, 'HLODLayer_Merged')
    assert.equal(rec.drawSource, undefined, 'no mesh of the scene draws an actor')
  })
  assert.equal(root.hlod, world.hlod, "each rank's HLOD 0 cell")
  assert.equal(root.structure!.roots.length, 3, 'one HLOD 1 root per HLOD 0 cell')
  assert.deepEqual([...rootWorldBox(root)!], [0, -0.25, -0.25, 3, 0.25, 0.25])
  // No actor's surface: no world to pack.
  assert.deepEqual(worldSelectionRoots(world, [], 7), [])
})

test("a world page lists one record of each bundle its bundle lists, in the cook's order", () => {
  const world = dag(),
    [{ pages }] = worldSelectionRoots(world, [actorSurface()], 7)
  const ranksOf = (bundle: number) =>
    pages.flatMap((_, rank) => (world.bundleOf[rank] === bundle ? [rank] : []))
  // Bundle 3 holds every cell's level 0 page and lists the root bundles 0, 1 and 2: cell 2's HLOD
  // 1 root, then cell 0's, then cell 1's.
  const [children, ...roots] = [3, 0, 1, 2].map(ranksOf)
  const listed = roots.map(([rank]) => rank)
  assert.deepEqual(
    listed.map((rank) => world.hlod.cells[rank]),
    [2, 0, 1],
    "the cook's order, not the cells'",
  )
  assert.equal(children.length, 3)
  for (const rank of children) {
    const dependencies = pages[rank].dependencies!
    assert.equal(dependencies, pages[children[0]].dependencies, 'one list per bundle, shared')
    assert.deepEqual(
      dependencies.map((rec) => pages.indexOf(rec)),
      listed,
      'one record of each bundle',
    )
  }
  for (const [rank] of roots) assert.deepEqual(pages[rank].dependencies, [], 'a root page, none')
})

test("a world page names to the residency the pages that replace it, as a primitive's does", () => {
  const world = dag(),
    [root] = worldSelectionRoots(world, [actorSurface()], 7),
    { pages } = root
  const placement = { baseOfRoot: new Int32Array([0]), packedCount: pages.length }
  const parentsOf = createPageParents([root], placement, (rec) => pages.indexOf(rec))
  const cells = world.hlod.cells
  // Each cell's level 0 page is replaced by its HLOD 1 root, which nothing replaces.
  pages.forEach((rec, rank) => {
    const roots = pages.filter((other, at) => other.level === 1 && cells[at] === cells[rank])
    assert.deepEqual(parentsOf(rec), rec.level === 0 ? roots : [], `rank ${rank}`)
  })
})

test('a world of no group — each actor one cluster — is packed all the same: every page a root, none replacing it', () => {
  // The cook's HLOD 1 roots alone, no group over any: a DAG without a structure (`structureIndex`).
  const roots = worldRootsDag().clusters.filter((cluster) => cluster.level === 1)
  const { clusters, culling } = inCullingOrder({
    clusters: roots.map((cluster, at) => ({ ...cluster, cluster: at })),
    groups: [],
  })
  const world = worldRootDag({ clusters, groups: [], culling, ...worldBinary() }, worldRootPages)!
  assert.equal(world.structure, undefined, 'no group, no structure')
  const [root] = worldSelectionRoots(world, [actorSurface()], 7)
  assert.equal(root.pages.length, 3)
  for (const rec of root.pages) {
    assert.equal(rec.group, null, 'nothing replaces it')
    assert.deepEqual(rec.dependencies, [], 'a root page, none')
  }
})

test('a world root whose actor has no surface is no page: the cover and the floor take no slot for it, and a page wearing one that lists its bundle is refused by name', () => {
  const surface = actorSurface()
  const world = dag(),
    top = world.structure!.roots[0],
    worn = world.pages as { material: number }[]
  worn[top].material = 1
  // A page wearing a surface whose bundle lists the root's would name vertices of a page no
  // record reads.
  assert.throws(
    () => worldSelectionRoots(world, [surface], 7),
    /BUNDLE_DEPENDENCY_UNRECORDED: bundle 3 lists bundle \d/,
  )
  // Those pages wear none either: the level 0 pages of bundle 3, which list every root bundle.
  world.bundleOf.forEach((bundle, rank) => {
    if (bundle === 3) worn[rank].material = 1
  })
  const [root] = worldSelectionRoots(world, [surface], 7)
  assert.equal(root.pages[top].url, '', 'the root no surface wears')
  const cover = rootCoverOf([root], createWebgpuPageTracking(root.pages))
  const holder = (world.pages[top] as { holder?: number }).holder!
  assert.ok(!root.pagesOf(holder).includes(root.pages[top]), 'its cell holds it not')
  assert.ok(
    !cover.bootstrap.some((page) => pageAddress(page) === ''),
    'no page read at an empty address',
  )
  assert.equal(cover.bootstrap.indexOf(root.pages[top]), -1)
})
