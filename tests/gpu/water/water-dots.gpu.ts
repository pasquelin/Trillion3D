// A bed under water that ripples, drawn at half its display's side while the view turns slowly, shows no more dots than the same bed
// dry (#1774, `waterDotsPage.ts`): its history follows the bed the water bends the eye to, not the water's surface. And under water
// that does not ripple, the view standing, the bed shows no more dots than the dry one either, and shimmers no more.
//
// The stones lie 5 mm at least from the bed and from those beside them, and none overlaps another (`waterDotsStones.ts`). The first
// scene laid 420 of them over one another, a hundredth of a millimetre apart: two surfaces that near may fight for the depth, with
// water or without, and still water over them, that does not ripple, already counted more dots than the dry bank. The scene changed
// for that alone; the bounds are those written before the first run, the dots of still water held to the same.
//
// It was not the reason: apart, the stones are dotted as much, dry and still. Some are drawn with holes, a pixel here and there, even at
// the display's own size and without a history, as a mesh that arrives is (`loadingDither`). The proof does not hold its bounds while
// they are counted.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { soundPageProof, type PageProofResult } from '../../kit/device/enginePageProof.ts'
import type { Dotted } from './waterDotsPage.ts'
import type { Shown } from './waterTargetSizePage.ts'

/** The most places that alternate under the water, for one on the dry bank and beside: ripples bend straight edges, and show more of them. */
const MORE = 1.5
const BESIDE = 20
/** The most a pixel under still water may change an image over one of the dry bank, levels. */
const SHIMMER = 0.05

test('the bed under rippled water is drawn with no more dots than the dry one, and does not shimmer under still water', async () => {
  const { images = [] } = (await soundPageProof(
    resolve(import.meta.dirname, 'waterDotsPage.ts'),
    'waterDots',
    'run',
  )) as PageProofResult & { images?: (Dotted & Shown)[] }
  console.log(JSON.stringify(images))
  assert.equal(images.length, 2)
  for (const { water, failed, errors, passes, drawn } of images) {
    assert.deepEqual([failed ?? null, errors], [null, []], water)
    assert.deepEqual(drawn, [320, 240], `${water}: half the display's side`)
    assert.ok(passes.length, `${water}: the water is drawn`)
  }
  const [, still] = images as [Dotted, Dotted]
  for (const { water, wet, dry } of images)
    assert.ok(
      wet.dots <= MORE * dry.dots + BESIDE,
      `${water}: ${wet.dots} places alternate under the water, ${dry.dots} on the dry bank`,
    )
  assert.ok(
    still.wet.change <= still.dry.change + SHIMMER,
    `a pixel changes by ${still.wet.change} levels an image under still water, ${still.dry.change} on the dry bank`,
  )
})
