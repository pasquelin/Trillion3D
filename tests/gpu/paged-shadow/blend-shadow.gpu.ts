// A blended surface's shadow is the opaque surface's: one estimator, the receiver's trace through
// the paged shadow maps, evaluated by the projection pass for an opaque pixel and by the fragment
// for a blended one (`pagedShadowTraceFactor`). The same receiver square, under the same wide sun and slats
// (`penumbraScene.ts`), drawn opaque, then blended at full opacity: the two images shade alike. The opaque receiver casts nothing
// into the maps (`receiverCasts`), as a blended one never does: the two are shaded by the same casters, so that a ray the opaque
// one's own depth would stop parts neither.
// The sun traces its disk by rays (`shadowRayCountDirectional`): with none, the default, its map
// is read through a filter of a few texels, a shadow with no penumbra, which shades a third of the
// receiver; and no bounced light reaches either receiver (`blendShadowPage.ts`). Its line prints,
// before the verdict, what separates the causes of two receivers shaded apart
// (`blendShadowReading.ts`).
//
//   node bench/dawn/proofs.ts tests/gpu/paged-shadow/blend-shadow.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  runPageProof,
  publishAndVerify,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'
import { pixelLuminance } from './shadowScene.ts'
import type { Shots } from './blendShadowPage.ts'

test('a blended receiver is shadowed as the opaque one, penumbra for penumbra', async () => {
  const result = (await runPageProof(
    resolve(import.meta.dirname, 'blendShadowPage.ts'),
    'blendShadow',
  )) as PageProofResult & Shots
  // What the line prints: the shots' readings, not their pixels nor the proof's own errors and events.
  const {
    opaque,
    blend,
    open,
    unavailable: _u,
    error: _e,
    errors: _es,
    events: _ev,
    ...report
  } = result
  const { blocks, readings, around } = report
  publishAndVerify({ ...result, passes: {} })
  for (const [name, shot] of Object.entries({ opaque, blend, open }))
    assert.ok(shot.held && shot.pixels.length > 0, `${name}: not held`)
  const a = Uint8Array.from(opaque.pixels),
    b = Uint8Array.from(blend.pixels),
    o = Uint8Array.from(open.pixels)
  const pixels = a.length / 4
  let shaded = 0,
    apart = 0,
    sumA = 0,
    sumB = 0,
    worst = 0
  for (let i = 0; i < pixels; i++) {
    const la = pixelLuminance(a, i),
      lb = pixelLuminance(b, i)
    if (pixelLuminance(o, i) - la > 4) shaded++
    const d = Math.abs(la - lb)
    worst = Math.max(worst, d)
    if (d > 2) apart++
    sumA += la
    sumB += lb
  }
  console.log(
    JSON.stringify({
      pixels,
      shaded,
      apart,
      worst,
      meanA: sumA / pixels,
      meanB: sumB / pixels,
      ...report,
    }),
  )
  assert.ok(shaded > pixels / 2, `the slats shade the receiver: ${shaded} of ${pixels}`)
  // Two opens of one scene draw the same image: the receiver opaque, its mask undenoised, twice. A noise that differs between them
  // would part the opaque and the blended receivers by itself.
  const again = readings?.pairs['raw/rawAgain']
  assert.equal(again?.blocks, 0, `two opens of one scene part by ${again?.blocks} blocks`)
  // The two scenes hold the same pages of the sun's maps around each parted pixel's rays, at the level they read: a page one holds and
  // the other does not moves a ray's samples to another resolution.
  // The first parted pixels' pages (`Readings.parted`: the first ones alone are read), each read on both sides — a level picked
  // and pages listed, not a failure to read them — before they are compared: the level picked and read, the page and the entries,
  // not the continuous level, which an ulp of depth moves.
  assert.equal(
    around?.length,
    readings?.parted.at.length,
    'the pages around the first parted pixels were read',
  )
  const compared = (
    pages: NonNullable<typeof around>[number]['opaque'],
    k: number,
    side: string,
  ) => {
    assert.ok(
      typeof pages.read === 'number' && 'entries' in pages,
      `no pages read at pixel ${k}, ${side}: ${pages.read}`,
    )
    const { picked, read, page, entries } = pages
    return { picked, read, page, entries }
  }
  for (const [k, pages] of (around ?? []).entries())
    assert.deepEqual(
      compared(pages.front, k, 'front'),
      compared(pages.opaque, k, 'opaque'),
      `the pages around pixel ${k}'s rays differ`,
    )
  // Undenoised, the front layer's mask is the opaque one's: the same receiver, rays and noise, no more pixels apart than two
  // opens part by — a fragment that traced its own share, dithered, would part from it pixel by pixel.
  const front = readings?.pairs['raw/rawBlend']
  assert.ok(
    front && again && front.apart <= again.apart,
    `the front layer's undenoised mask parts from the opaque one at ${front?.apart} pixels`,
  )
  // The blended receiver reads its sun's share where the front layer's projection packed it, denoised as the opaque mask is
  // (#1679): the same share, block for block.
  assert.ok(
    blocks && blocks.worstBlock <= 2,
    `${blocks?.blocks} blocks differ by more than two steps`,
  )
  assert.ok(Math.abs(sumA - sumB) / pixels <= 0.5, 'the mean shading is the same')
})
