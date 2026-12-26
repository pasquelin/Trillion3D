// The thin water's cost scene draws the shares of the view it names (`thinWaterCostPage.ts`), pixel by pixel.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  assertSoundProof,
  runPageProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'
import type { coverage } from './thinWaterCostPage.ts'
import { CASES, COVERAGE_SIZE, type Case } from './thinWaterCostScene.ts'

const PAGE = resolve(import.meta.dirname, 'thinWaterCostPage.ts'),
  [WIDE, HIGH] = COVERAGE_SIZE

/** How far a share may be from the one named: the border's pixels, two of them along the whole edge of the view. */
const BORDER = (4 * (WIDE + HIGH)) / (WIDE * HIGH)

test('the water of each case draws the share of the view the case names', async () => {
  const result = (await runPageProof(PAGE, 'thinWaterCost', 'coverage')) as PageProofResult &
    Awaited<ReturnType<typeof coverage>>
  assertSoundProof(result)
  console.log(JSON.stringify(result.shares))
  for (const [name, share] of Object.entries(CASES))
    assert.ok(Math.abs(result.shares[name as Case] - share) <= BORDER, name)
})
