// A shadow view visits a cell of the placement tree only where a page it draws can need one of its
// members (`traversalWgsl.ts`, `pagedShadowDescentCellDraws`): no cluster drawn into a page
// is lost. The
// page (`descentPagesPage.ts`) plays a field of casters in two light groups, a mover and a
// caster at a lamp, under two shadowed suns and a shadowed point lamp, on two devices: the engine as
// it ships, and one under the diagnostic GPU variant `descent-cells-untested`, whose cells all stay
// untested. At each step — the view held, a slide that asks pages beside cached
// ones, the first frame after it, each frame of a moving caster and of it stopped, the view held
// again — both pools hold the same words under every mapped page, both layers, and both images are
// one; the engine as it ships rejects cells the other opens.
//
//   node bench/dawn/proofs.ts tests/gpu/paged-shadow/descent-pages.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  assertSoundProof,
  runPageProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'
import type { DescentPagesProof } from './descentPagesPage.ts'
import { assertSameSteps } from './descentSteps.fixture.ts'

test('the shadow pages hold the same depths whether a view visits every cell or those its pages need', async () => {
  const result = (await runPageProof(
    resolve(import.meta.dirname, 'descentPagesPage.ts'),
    'pagedShadowDescentPages',
  )) as PageProofResult & DescentPagesProof
  assertSoundProof(result)
  console.log(JSON.stringify(result))
  const { cells: shipped, untested: other } = result
  assert.ok(shipped && other, 'both plays ran')
  assert.ok(shipped.patched > 0 && other.patched > 0, 'both descents count their cells')
  assert.equal(shipped.variant, undefined, 'the engine as it ships')
  assert.equal(other.variant, 'descent-cells-untested', 'the other one dispatches no class kernel')
  const { shipped: rejected, other: before } = assertSameSteps(shipped, other)
  // The test is not idle: the engine as it ships rejects cells the other opens.
  assert.ok(rejected > before, `${rejected} cells rejected, ${before} without the classes`)
})
