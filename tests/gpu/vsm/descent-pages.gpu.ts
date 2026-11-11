// A shadow view visits a cell of the placement tree only where a page it draws can need one of its
// members (`traversalWgsl.ts`, `vsmDescentCellDraws`), as the reference culls each chunk of its instance
// hierarchy against the view's uncached pages, its static chunks apart
// (`NaniteInstanceHierarchyCulling.usf` 118-125, 184-199): no cluster drawn into a page is lost. The
// page (`descentPagesPage.ts`) plays a field of casters in two lighting channels, a mover and a
// caster at a lamp, under two shadowed suns and a shadowed point lamp, on two devices: the engine as
// it ships, and one whose cells all stay untested; the suns' clipmaps cached, then holding the
// prefiltered distant shadow. At each step — the view held, a slide that asks pages beside cached
// ones, the first frame after it, each frame of a moving caster and of it stopped, the view held
// again — both pools hold the same words under every mapped page, both layers, and both images are
// one; the engine as it ships rejects cells the other opens.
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
  )) as PageProofResult & DescentPagesProof
  assertSoundProof(result)
  console.log(JSON.stringify(result))
  for (const [shipped, other] of [
    [result.cells, result.untested],
    [result.cellsPrefiltered, result.untestedPrefiltered],
  ] as const) {
    assert.ok(shipped && other, 'both plays ran')
    assert.ok(shipped.patched > 0 && other.patched > 0, 'both descents count their cells')
    assert.equal(shipped.unmade, 0, 'the engine as it ships')
    assert.ok(other.unmade > 0, 'the other one compiled its descent without its classes')
    assert.deepEqual(Object.keys(shipped.steps), Object.keys(other.steps))
    let rejected = 0,
      before = 0
    for (const [step, { pages, image, cells }] of Object.entries(shipped.steps)) {
      assert.ok(!pages.startsWith('0:') && pages !== 'none', `${step}: pages are mapped`)
      assert.equal(pages, other.steps[step]!.pages, `${step}: the pages`)
      assert.equal(image, other.steps[step]!.image, `${step}: the image`)
      assert.ok(cells >= 0 && other.steps[step]!.cells >= 0, `${step}: the cells are counted`)
      rejected += cells
      before += other.steps[step]!.cells
    }
    // The test is not idle: the engine as it ships rejects cells the other opens.
    assert.ok(rejected > before, `${rejected} cells rejected, ${before} without the classes`)
    // The mover's shadow moves: its frames draw other pages and other images.
    const moved = Object.entries(shipped.steps).filter(([step]) => step.startsWith('moved'))
    assert.ok(new Set(moved.map(([, { pages }]) => pages)).size > 1, 'the moving pages change')
    assert.ok(new Set(moved.map(([, { image }]) => image)).size > 1, 'the moving images change')
  }
})
