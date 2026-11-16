// A shadow view sees a box too wide for a test of its pages untested (`traversalWgsl.ts`,
// `pagedShadowBoxPastPageLevel`), as the reference's node, instance and chunk culls leave a rect past the
// pyramid level where a page is 4x4 texels: such a test read the pyramid page by page in one thread,
// up to the map's whole stale rect, and the box's children, narrower, are each tested in turn, down to
// the clusters the cull tests page by page. No cluster drawn differs. The page (`descentWidePage.ts`)
// plays the cells' proof's field of casters, its mover and its lamp on two devices: the engine as it
// ships, and one whose descent tests every box page by page, as before the rule. At each step — the
// view held, a slide that asks pages beside cached ones, each frame of a moving caster and of it
// stopped, the view held again — both pools hold the same words under every mapped page, both
// layers, and both images are one; the engine as it ships saw boxes too wide.
//
//   node bench/dawn/proofs.ts tests/gpu/pagedShadow/descent-wide.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  assertSoundProof,
  runPageProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'
import type { DescentWideProof } from './descentWidePage.ts'

test('the shadow pages hold the same depths whether a view sees a wide box or tests its pages', async () => {
  const result = (await runPageProof(
    resolve(import.meta.dirname, 'descentWidePage.ts'),
    'pagedShadowDescentWide',
  )) as PageProofResult & DescentWideProof
  assertSoundProof(result)
  console.log(JSON.stringify(result))
  const { wide: shipped, pages: before } = result
  assert.ok(shipped && before, 'both plays ran')
  assert.ok(shipped.patched > 0 && before.patched > 0, 'both descents were rewritten')
  assert.deepEqual(Object.keys(shipped.steps), Object.keys(before.steps))
  let seen = 0
  for (const [step, { pages, image, cells }] of Object.entries(shipped.steps)) {
    assert.ok(!pages.startsWith('0:') && pages !== 'none', `${step}: pages are mapped`)
    assert.equal(pages, before.steps[step]!.pages, `${step}: the pages`)
    assert.equal(image, before.steps[step]!.image, `${step}: the image`)
    assert.equal(before.steps[step]!.cells, 0, `${step}: the page-by-page descent counts none`)
    assert.ok(cells >= 0, `${step}: the wide boxes are counted`)
    seen += cells
  }
  // The test is not idle: the engine as it ships saw boxes too wide, which the other tested page by page.
  assert.ok(seen > 0, `${seen} boxes seen too wide`)
  // The mover's shadow moves: its frames draw other pages and other images.
  const moved = Object.entries(shipped.steps).filter(([step]) => step.startsWith('moved'))
  assert.ok(new Set(moved.map(([, { pages }]) => pages)).size > 1, 'the moving pages change')
  assert.ok(new Set(moved.map(([, { image }]) => image)).size > 1, 'the moving images change')
})
