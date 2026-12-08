// What the two descent proofs read of their two plays (`descent-pages.gpu.ts`, `descent-wide.gpu.ts`):
// at each step both pools hold the same words under every mapped page and both images are one, and
// the mover's shadow moves.
import assert from 'node:assert/strict'
import type { DescentPlay } from './descentPagesPage.ts'

/** Asserts `other` holds `shipped`'s steps, each's pages mapped, the same pages and the same image in
 *  both, the cells each counted at least none, and the mover's frames drawing other pages and other
 *  images: the cells each play counted over its steps. */
export function assertSameSteps(shipped: DescentPlay, other: DescentPlay) {
  assert.deepEqual(Object.keys(shipped.steps), Object.keys(other.steps))
  const counted = { shipped: 0, other: 0 }
  for (const [step, { pages, image, cells }] of Object.entries(shipped.steps)) {
    const twin = other.steps[step]!
    assert.ok(!pages.startsWith('0:') && pages !== 'none', `${step}: pages are mapped`)
    assert.equal(pages, twin.pages, `${step}: the pages`)
    assert.equal(image, twin.image, `${step}: the image`)
    assert.ok(cells >= 0 && twin.cells >= 0, `${step}: the cells are counted`)
    counted.shipped += cells
    counted.other += twin.cells
  }
  // The mover's shadow moves: its frames draw other pages and other images.
  const moved = Object.entries(shipped.steps).filter(([step]) => step.startsWith('moved'))
  assert.ok(new Set(moved.map(([, { pages }]) => pages)).size > 1, 'the moving pages change')
  assert.ok(new Set(moved.map(([, { image }]) => image)).size > 1, 'the moving images change')
  return counted
}
