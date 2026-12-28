// A bloom taken from its Gaussian glow to a convolution and back draws the image it drew first, and its session closes with
// nothing its teardown forgot (#1729): each method gives back what it drew with, and makes it again when it is asked.
//
//   node bench/dawn/proofs.ts tests/gpu/post/bloom-method.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { type PageProofResult, soundPageProof } from '../../kit/device/enginePageProof.ts'

test('a bloom that changes method and back draws its first glow again and forgets nothing', async () => {
  const page = resolve(import.meta.dirname, 'bloomMethodPage.ts')
  const { images, forgotten } = (await soundPageProof(page, 'bloomMethod')) as PageProofResult & {
    images: string[]
    forgotten: string[]
  }
  const [bare, gaussian, convolution, again] = images
  assert.equal(
    new Set([bare, gaussian, convolution]).size,
    3,
    `each method draws a glow of its own: ${images.map((digest) => digest.slice(0, 8)).join(', ')}`,
  )
  assert.equal(again, gaussian, 'the Gaussian glow made again is the first one')
  assert.deepEqual(forgotten, [])
})
