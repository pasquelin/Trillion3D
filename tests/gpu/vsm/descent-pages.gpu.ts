// A shadow view visits a cell of the placement tree only where a page it draws can need one of its
// members (`traversalWgsl.ts`, `vsmDescentCellDraws`), as the reference culls each chunk of its instance
// hierarchy against the view's uncached pages, its static chunks apart
// (`NaniteInstanceHierarchyCulling.usf` 118-125, 184-199): no cluster drawn into a page is lost. The
// page (`descentPagesPage.ts`) plays a field of casters and a mover under a shadowed sun twice, on two
// devices: the engine as it ships, and one whose cells all stay untested. At each step — the view
// held, a slide that asks pages beside cached ones, the first frame after it, each frame of a moving
// caster, the view held again — both pools hold the same words under every mapped page, both layers,
// and both images are one.
//
//   node bench/dawn/proofs.ts tests/gpu/vsm/descent-pages.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  assertSoundProof,
  runPageProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'
import type { DescentPagesProof } from './descentPagesPage.ts'

test('the shadow pages hold the same depths whether a view visits every cell or those its pages need', async () => {
  const result = (await runPageProof(
    resolve(import.meta.dirname, 'descentPagesPage.ts'),
    'vsmDescentPages',
  )) as PageProofResult & Partial<DescentPagesProof>
  assertSoundProof(result)
  const { cells, untested } = result
  console.log(JSON.stringify({ cells, untested }))
  assert.ok(cells && untested, 'both plays ran')
  assert.equal(cells.patched, 0, 'the engine as it ships')
  assert.ok(untested.patched > 0, 'the other one compiled its descent without its classes')
  assert.deepEqual(Object.keys(cells.steps), Object.keys(untested.steps))
  for (const [step, { pages, image }] of Object.entries(cells.steps)) {
    assert.ok(!pages.startsWith('0:') && pages !== 'none', `${step}: pages are mapped`)
    assert.equal(pages, untested.steps[step]!.pages, `${step}: the pages`)
    assert.equal(image, untested.steps[step]!.image, `${step}: the image`)
  }
  // The mover's shadow moves: its frames draw other pages and other images.
  const moved = Object.entries(cells.steps).filter(([step]) => step.startsWith('moved'))
  assert.ok(new Set(moved.map(([, { pages }]) => pages)).size > 1, 'the moving pages change')
  assert.ok(new Set(moved.map(([, { image }]) => image)).size > 1, 'the moving images change')
})
