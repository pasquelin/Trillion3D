// The world HLOD as the cut's records: every cluster is a geometry page in world space worn in its
// actor's flattened surface, listing the bundles its own is installed after and naming the group
// that replaces it as a primitive's page does, a cluster whose actor has none a record without a
// page, and a world with no surface is not packed at all. On the cook's world fixture.
import test from 'node:test'
import assert from 'node:assert/strict'
import { worldRootsDag, worldRootsFixture } from './worldRootsPages.fixture.ts'
import { inCullingOrder } from './worldCulling.fixture.ts'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { hlodOf } from './worldHlod.fixture.ts'
import { createPlacementRows } from '../../placement/rows/rows.ts'
import { worldSelectionRoots } from './worldRecords.ts'
import { sourceSurface } from '../pages/surface.ts'
import { drawSourceOf } from '../selection/drawSource.ts'
import { rootCoverOf } from '../../frame/prepare/rootCover.ts'
import { pageAddress } from '../rows/page/pageSlots.ts'
import { createWebgpuPageTracking } from '../rows/page/pageTracking.ts'
import { rootWorldBox } from '../selection/rootWorld.ts'
import { createPageParents } from '../selection/pageParents.ts'

/** The cook's world, every cluster worn by actor 0. */
const dag = () => hlodOf(worldRootsFixture(undefined, true).spec, worldRootsDag())

/** The surface actor 0 wears: a scene mesh's. */
const actorSurface = () => sourceSurface(drawSourceOf(G.triangleMesh(G.standardSurface())))

test('an actor is a root of its own, each cluster a geometry page worn in its flattened surface', () => {
  const surface = actorSurface()
  const world = dag(),
    roots = worldSelectionRoots(world, [surface], 7)
  assert.deepEqual(
    roots.map(({ hlod }) => hlod),
    [0, 1, 2].map((cell) => ({ cell, layer: 1 })),
    'one a cell, an actor of HLOD 1',
  )
  roots.forEach((root, cell) => {
    const actor = world.actors[cell],
      named = world.pagesOf(actor.hlod)
    assert.deepEqual([root.pages.length, actor.clusters], [named.length, named.length])
    root.pages.forEach((rec, rank) => {
      const page = named[rank]
      assert.equal(rec.material, surface)
      assert.equal(rec.renderOrder, 7)
      assert.equal(rec.url, page.url)
      assert.equal(rec.geometryPage?.url, page.url, 'the pool reads it at its world address')
      assert.equal(rec.geometryPage?.bytes, page.page?.bytes)
      assert.equal(rec.parentError, page.parentError)
      assert.equal(rec.hlodLayer, 1, 'the layer above its cell')
      assert.equal(rec.drawSource, undefined, 'no mesh of the scene draws an actor')
    })
    assert.equal(root.structure!.roots.length, 1, 'one HLOD 1 root')
    assert.deepEqual([...rootWorldBox(root)!], [cell, -0.25, -0.25, cell + 1, 0.25, 0.25])
  })
  // No actor's surface: no actor to pack.
  assert.deepEqual(worldSelectionRoots(world, [], 7), [])
})

test('an actor is placed once a row of its model, its placements sharing its records', () => {
  const roots = worldSelectionRoots(dag(), [actorSurface()], 7, createPlacementRows(2))
  assert.deepEqual(
    roots.map(({ hlod, placement }) => [hlod.cell, placement!.index]),
    [0, 1, 2].flatMap((cell) => [
      [cell, 0],
      [cell, 1],
    ]),
  )
  assert.equal(roots[0].pages, roots[1].pages)
  assert.equal(roots[0].world, roots[2].world, 'one world a row: its blended copies are kept by it')
  assert.notEqual(roots[0].world, roots[1].world)
})

test('the actors of one shape share its links, each its own clusters and bounds, their box made when read', () => {
  const [one, other] = worldSelectionRoots(dag(), [actorSurface()], 7)
  assert.equal(one.structure, other.structure)
  assert.equal(one.culling!.links, other.culling!.links)
  assert.notEqual(one.pages, other.pages)
  assert.notDeepEqual(one.localBox, other.localBox)
  assert.equal(one.worldBox, undefined, 'no box before a reader asks')
  assert.equal(rootWorldBox(one), one.worldBox)
})

test('a world page lists one record of the bundle its bundle lists, its own cell\u2019s', () => {
  for (const { pages } of worldSelectionRoots(dag(), [actorSurface()], 7)) {
    const [root, child] = [1, 0].map((level) => pages.find((page) => page.level === level)!)
    assert.deepEqual(child.dependencies, [root])
    assert.deepEqual(root.dependencies, [], 'a root page, none')
  }
})

test("a world page names to the residency the pages that replace it, as a primitive's does", () => {
  for (const root of worldSelectionRoots(dag(), [actorSurface()], 7)) {
    const { pages } = root
    const placement = { baseOfRoot: new Int32Array([0]), packedCount: pages.length }
    const parentsOf = createPageParents([root], placement, (rec) => pages.indexOf(rec))
    // The cell's level 0 page is replaced by its HLOD 1 root, which nothing replaces.
    const top = pages.filter((rec) => rec.level === 1)
    for (const rec of pages) assert.deepEqual(parentsOf(rec), rec.level === 0 ? top : [])
  }
})

test('an actor of no group — one cluster — is packed all the same: its page a root, none replacing it', () => {
  // The cook's HLOD 1 roots alone, no group over any: actors without a structure (`structureIndex`).
  const { spec } = worldRootsFixture(),
    bundles = spec.bundles.slice(0, 3)
  const clusters = worldRootsDag()
    .clusters.filter((cluster) => cluster.level === 1)
    .map((cluster, at) => ({ ...cluster, cluster: at }))
  const world = hlodOf(
    {
      ...spec,
      bundles,
      payload: { ...spec.payload, bytes: bundles.reduce((sum, { bytes }) => sum + bytes, 0) },
      pages: spec.pages.filter(({ bundle }) => bundle < 3),
      hlod: [[1], [2], [0]],
    },
    inCullingOrder({ clusters, groups: [] }),
  )
  const roots = worldSelectionRoots(world, [actorSurface()], 7)
  assert.equal(roots.length, 3)
  for (const root of roots) {
    assert.equal(root.structure, undefined, 'no group, no structure')
    const [rec] = root.pages
    assert.equal(rec.group, null, 'nothing replaces it')
    assert.deepEqual(rec.dependencies, [], 'a root page, none')
  }
})

test('an actor\u2019s root that wears no surface is no page: the cover and the floor take no slot for it, and a page wearing one that lists its bundle is refused by name', () => {
  const surface = actorSurface()
  const bare = new Set<number>()
  const read = dag(),
    top = read.actors[0].structure!.roots[0]
  // The clusters `bare` names, of the first actor, wear a material the scene has no surface of.
  const pagesOf: typeof read.pagesOf = (hlod) =>
    read
      .pagesOf(hlod)
      .map((page, rank) => (hlod.cell === 0 && bare.has(rank) ? { ...page, material: 1 } : page))
  const world = { ...read, pagesOf }
  bare.add(top)
  // A page wearing a surface whose bundle lists the root's would name vertices of a page no
  // record reads.
  assert.throws(
    () => worldSelectionRoots(world, [surface], 7),
    /BUNDLE_DEPENDENCY_UNRECORDED: bundle \d lists bundle \d/,
  )
  // Nor does that page wear one: the level 0 page.
  bare.add(1 - top)
  const [root] = worldSelectionRoots(world, [surface], 7)
  assert.equal(root.pages[top].url, '', 'the root no surface wears')
  const cover = rootCoverOf([root], createWebgpuPageTracking(root.pages))
  assert.ok(
    !root.pages.some(({ holder, url }) => holder !== undefined && url),
    'its cell holds it not',
  )
  assert.ok(
    !cover.bootstrap.some((page) => pageAddress(page) === ''),
    'no page read at an empty address',
  )
  assert.equal(cover.bootstrap.indexOf(root.pages[top]), -1)
})
