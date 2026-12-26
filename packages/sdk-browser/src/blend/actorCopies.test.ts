// The blended pages of a world's HLOD actors, on the cook's world fixture (three actors, two pages
// each): one copy a surface and placement however many actors wear it, whose box holds them all, and
// whose entries are the pages of that placement's actors wearing it, each once.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../scene/host/graph/graph.fixture.ts'
import { drawSourceOf } from '../geometry/selection/drawSource.ts'
import { sourceSurface } from '../geometry/pages/surface.ts'
import { worldSelectionRoots } from '../geometry/hlod/worldRecords.ts'
import { hlodOf } from '../geometry/hlod/worldHlod.fixture.ts'
import { worldRootsDag, worldRootsFixture } from '../geometry/hlod/worldRootsPages.fixture.ts'
import { pagedBlendCopiesOf } from '../frame/prepare/setupCatalogue.ts'
import { createPlacementRows } from '../placement/rows/rows.ts'
import { growRowRoots, type Rebound } from '../placement/growth/growth.ts'
import type { BlendCopy } from '../geometry/cluster/blendCopyContract.ts'
import type { BlendGpuItem } from './state.ts'
import { createTransparentTable } from './transparent/table.ts'

const glass = () =>
  sourceSurface(
    drawSourceOf(G.triangleMesh(G.standardSurface({ transparent: true, opacity: 0.5 }))),
  )

/** The actors of the fixture's world, placed twice, cluster `rank` of cell `cell` wearing
 *  `surfaces[wears(cell, rank)]`: their roots, their rows and the copies made of them. */
function world(surfaces = [glass()], wears = (_cell: number, _rank: number) => 0) {
  const dag = hlodOf(worldRootsFixture(undefined, true).spec, worldRootsDag())
  const pagesOf: typeof dag.pagesOf = (hlod) =>
    dag.pagesOf(hlod).map((page, rank) => ({ ...page, material: wears(hlod.cell, rank) }))
  const rows = createPlacementRows(2),
    roots = worldSelectionRoots({ ...dag, pagesOf }, surfaces, 1, rows),
    held: Parameters<typeof pagedBlendCopiesOf>[1] = new Map()
  return { roots, rows, held, copies: pagedBlendCopiesOf(roots, held) }
}

/** The root and page ranks each of `copies` draws, in its order. */
function drawnBy(roots: ReturnType<typeof world>['roots'], copies: readonly BlendCopy[]) {
  const pages = roots.flatMap((root) => root.pages),
    from = roots.flatMap(({ pages: own }, at) => own.map((_, rank) => [at, rank])),
    items = copies.map(({ matrix, surface }) => ({ matrix, surface }) as BlendGpuItem)
  const { itemRanges, pageOfEntry } = createTransparentTable(roots, pages, items)
  return items.map((_, k) => {
    const [first, count] = itemRanges.subarray(2 * k)
    return Array.from(pageOfEntry.subarray(first, first + count), (page) => from[page])
  })
}

test('a glass every actor wears is one copy a placement, its box holding them all, its entries their pages', () => {
  const { roots, held, copies } = world()
  assert.equal(copies.length, 2)
  copies.forEach((copy, index) => {
    assert.equal(copy.placement!.index, index)
    assert.deepEqual([...copy.localBox!], [0, -0.25, -0.25, 3, 0.25, 0.25])
  })
  assert.deepEqual([...roots[0].localBox!], [0, -0.25, -0.25, 1, 0.25, 0.25], 'no root’s box moved')
  // Roots are ranked actor by actor, a row each: actor `cell` of placement `index` is 2·cell + index.
  assert.deepEqual(
    drawnBy(roots, copies),
    [0, 1].map((index) => [0, 1, 2].flatMap((cell) => [0, 1].map((r) => [2 * cell + index, r]))),
  )
  assert.deepEqual(pagedBlendCopiesOf(roots, held), [], 'made once')
})

test('two glasses are a copy each, of the pages that wear it alone', () => {
  const { roots, copies } = world([glass(), glass()], (cell, rank) => Number(cell + rank === 1))
  assert.equal(copies.length, 4)
  const drawn = drawnBy(roots, copies)
  copies.forEach((copy, k) => {
    for (const [at, rank] of drawn[k]) {
      assert.equal(roots[at].pages[rank].material, copy.surface)
      assert.equal(roots[at].world, copy.matrix)
    }
  })
  assert.deepEqual(drawn.map((own) => own.length).sort(), [2, 2, 4, 4], 'each page once')
})

test('a row a growth adds brings one copy, its actors on one view as an open puts them', () => {
  const { roots, rows, held } = world()
  const rebound: Rebound = new Map(),
    added = growRowRoots(roots, rows, createPlacementRows(3), rebound)
  assert.equal(added.length, 3)
  assert.equal(new Set(added.map((root) => root.world)).size, 1)
  assert.equal(new Set(roots.map((root) => root.world)).size, 2, 'the rows held, a view each still')
  assert.equal(pagedBlendCopiesOf(added, held).length, 1)
})
