// A source with a page no visibility identifier addresses is left out of the open by name, the open
// going on with the others (`collectClusterPages`, `unaddressedPage`), as a join is refused by it —
// where the page was taken and the write of its record threw at its first install
// (`assertVisibilityPageTriangles`).
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { visibilityPageTooWide } from '../../visibility/types.ts'
import { VIS_MAX_PAGE_TRIANGLES } from '../../visibility/visWords.ts'
import { collectFixture, dagFixture } from './dag.fixture.ts'

/** Corners of the root page of the wide mesh: one triangle past what an identifier addresses. */
const WIDE = 3 * (VIS_MAX_PAGE_TRIANGLES + 1)

/** The test DAG's scene, and beside it a second mesh whose primitive's root page is `WIDE`. */
function withWideMesh() {
  const fixture = dagFixture()
  const [narrow] = fixture.metadata.primitives
  const pages = narrow.pages.map((page) => ({
    ...page,
    url: `wide-${page.url}`,
    count: page.url === 'root' ? WIDE : page.count,
  }))
  for (const [k, page] of pages.entries())
    fixture.indices.set(page.url, new Uint32Array(page.count).fill(k % 3))
  fixture.metadata.primitives.push({ ...narrow, mesh: 1, pages })
  const wide = G.mesh(fixture.geometry, G.basicSurface({ side: G.DOUBLE_SIDE }))
  fixture.source.add(wide)
  fixture.associations.set(wide, { meshes: 1, primitives: 0 })
  return fixture
}

test('a source with a page no identifier addresses is left out of the open by name, the others collected', () => {
  const told: string[] = []
  const { roots, allPages } = collectFixture(withWideMesh(), {
    refused: (error) => told.push(error.message),
  })
  assert.deepEqual(told, [
    `a page wider than a visibility identifier addresses (wide-root: ${WIDE} corners, ${WIDE - 3} at most)`,
  ])
  assert.deepEqual(
    allPages.map((page) => page.url),
    ['leaf0', 'leaf1', 'leaf2', 'leaf3', 'mid-left', 'mid-right', 'root'],
    'its records left out, the narrow mesh kept',
  )
  assert.equal(roots.length, 1, 'its placement left out')
})

test('a collection told of no refusal throws it by name', () => {
  assert.throws(() => collectFixture(withWideMesh()), /\(wide-root: 771 corners, 768 at most\)/)
})

test('a page is too wide past the triangles an identifier addresses, or with no whole count of them', () => {
  assert.equal(visibilityPageTooWide(VIS_MAX_PAGE_TRIANGLES), false)
  assert.equal(visibilityPageTooWide(0), false)
  assert.equal(visibilityPageTooWide(VIS_MAX_PAGE_TRIANGLES + 1), true)
  assert.equal(visibilityPageTooWide(1 / 3), true)
})
