// A sun that comes to cast its shadow during a session never costs an image its front pass (#1679): while the front stage the pass
// draws with once the sun's shadow is projected onto the nearest translucent layer (its shaded variant) compiles, the pass draws
// with the plain one of the same outputs (`drawnSet`), so the image the sun's shadow is first projected in draws the front layer,
// and the pane it holds keeps the reflection the trace answers there. Each image after the sun casts shows the pane as the session
// at rest after them does, its mean within four steps over the pane's pixels. Red where that stage was first asked by the image
// that projects the sun's shadow and nothing stood in for it: swapped in, the front pass drawn in none of the images it compiles
// over, the pane reflects the black environment alone in them (before 7967a38f47).
//
//   node bench/dawn/proofs.ts tests/gpu/paged-shadow/sun-lit-front-pass.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  runPageProof,
  publishAndVerify,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'
import type { Shots } from './sunLitFrontPassPage.ts'
import { pixelLuminance } from './shadowScene.ts'

test('the images after a sun comes to cast its shadow each draw the pane’s reflection', async () => {
  const result = (await runPageProof(
    resolve(import.meta.dirname, 'sunLitFrontPassPage.ts'),
    'sunLitFrontPass',
  )) as PageProofResult & Shots
  const { after, ...rest } = result
  publishAndVerify({ ...rest, passes: {} })
  assert.ok(result.rested, 'the session rested before the sun cast')
  const [held, bare] = [Uint8Array.from(result.held), Uint8Array.from(result.bare)]
  // The pane's pixels: where the scene with it differs from the scene without it.
  const pane: number[] = []
  for (let i = 0; i < held.length / 4; i++)
    if (Math.abs(pixelLuminance(held, i) - pixelLuminance(bare, i)) > 20) pane.push(i)
  assert.ok(pane.length > held.length / 4 / 20, `the pane shows: ${pane.length} pixels`)
  const gaps = after.map((pixels) => {
    const after = Uint8Array.from(pixels)
    let sum = 0
    for (const i of pane) sum += Math.abs(pixelLuminance(after, i) - pixelLuminance(held, i))
    return Math.round((sum / pane.length) * 10) / 10
  })
  console.log(JSON.stringify({ pane: pane.length, gaps }))
  const worst = gaps.reduce((a, b) => Math.max(a, b), 0)
  assert.ok(worst <= 4, `an image after the sun cast parts from the pane at rest by ${worst} steps`)
})
