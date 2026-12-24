// Thin water that leaves gives its memory back though the view stands still, and is whole in the first image it is back in
// (`waterReturnPage.ts`): the books of the device hold nothing of it meanwhile, that image is to the bit the one before it
// left, and the device refused nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  assertSoundProof,
  runPageProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'
import { gaps } from '../../kit/device/patternImage.ts'
import type { run } from './waterReturnPage.ts'

const PAGE = resolve(import.meta.dirname, 'waterReturnPage.ts')

test('the water gone, nothing of it is held; back, its first image is whole', async () => {
  const result = (await runPageProof(PAGE, 'waterReturn', 'run')) as PageProofResult &
    Awaited<ReturnType<typeof run>>
  assertSoundProof(result)
  const { wet, dry, back, errors } = result
  console.log(JSON.stringify({ wet: wet.bytes, dry: dry.bytes, back: back.bytes }))
  assert.deepEqual(errors, [])
  assert.ok(gaps(dry.pixels, wet.pixels).texels > 0, 'the water shows')
  assert.ok(wet.bytes > 0)
  assert.equal(dry.bytes, 0, 'all given back')
  assert.equal(back.images, 1, 'one image drawn')
  assert.equal(back.bytes, wet.bytes, 'made again, no more')
  assert.deepEqual(
    gaps(back.pixels, wet.pixels).texels,
    0,
    'the first image back is the one before',
  )
})
