// Thin water out of the view costs the image nothing and is whole in the first image it enters (`waterTurnPage.ts`): no pass of it
// encoded with the camera's back to it; the first image of a turn towards it, for a world that never showed it and for one that
// did, to the bit the image held after; and the GPU's time of the view without it, that of the scene without water, within what the
// same measure strays by from one round to the next.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  assertSoundProof,
  runPageProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'
import { gaps } from '../../kit/device/patternImage.ts'
import type { cost, turn } from './waterTurnPage.ts'

const PAGE = resolve(import.meta.dirname, 'waterTurnPage.ts')

test('a turn of the camera towards the water shows it whole in the first image it enters', async () => {
  const result = (await runPageProof(PAGE, 'waterTurn', 'turn')) as PageProofResult &
    Awaited<ReturnType<typeof turn>>
  assertSoundProof(result)
  const { first, held, back, without, away, entered } = result
  assert.equal(away, 0, 'no pass of the water behind the camera')
  assert.ok(entered > 0)
  assert.ok(gaps(without, held).texels > 0, 'the water shows')
  assert.deepEqual([first.images, back.images], [1, 1])
  assert.equal(gaps(first.pixels, held).texels, 0, 'never shown before')
  assert.equal(gaps(back.pixels, held).texels, 0, 'shown before')
})

test('out of view, the water takes no time of the GPU', async () => {
  const result = (await runPageProof(PAGE, 'waterTurn', 'cost')) as PageProofResult &
    Awaited<ReturnType<typeof cost>>
  assertSoundProof(result)
  const sorted = (values: number[]) => values.toSorted((a, b) => a - b),
    middle = (values: number[]) => sorted(values)[values.length >> 1]!
  const { withWater, without } = result,
    spread = sorted(without).at(-1)! - sorted(without)[0]!
  console.log(JSON.stringify({ withWater, without }))
  assert.ok(Math.abs(middle(withWater) - middle(without)) <= spread)
})
