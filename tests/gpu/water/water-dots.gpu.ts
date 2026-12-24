// A bed under water that ripples, drawn at half its display's side while the view turns slowly, shows no more dots than the same bed
// dry (#1774, `waterDotsPage.ts`): its history follows the bed the water bends the eye to, not the water's surface. And under water
// that does not ripple, the view standing, the bed shows no more dots than the dry one either, and shimmers no more.
//
// The stones lie 5 mm at least from the bed and from those beside them, and none overlaps another (`waterDotsStones.ts`). The first
// scene laid 420 of them over one another, a hundredth of a millimetre apart: two surfaces that near may fight for the depth, with
// water or without, and still water over them, that does not ripple, already counted more dots than the dry bank. The scene changed
// for that alone; the bounds are those written before the first run, the dots of still water held to the same.
//
// It was not the reason: apart, the stones were dotted as much, dry and still. They arrive a few an image after the first one, each
// through a dither (`loadingDither`), and the images were counted while they did. So the dither is off, and nothing is counted before
// every stone is there. A third world has its stones move by themselves under still water, held to the same bound of dots.
//
// It does not hold its bounds yet, but for the stones that swim. Dots an image, the bed read between four texels of the scene's copy, then
// at the nearest one and taken by the history where it was read (`waterNearest`): still water 584 then 250, stones that swim 523 then 442
// (485 allowed), ripples 386 then 746; dry, 49, 310 and 49. Between four texels an edge of still water shows twice, a rendered pixel apart, at
// places no jitter moves. At the nearest one, ripples make texels beside each other skip or repeat a place of the bed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { soundPageProof, type PageProofResult } from '../../kit/device/enginePageProof.ts'
import type { Dotted } from './waterDotsPage.ts'
import { stonesOf } from './waterDotsStones.ts'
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
  assert.equal(images.length, 3)
  for (const { water, there, failed, errors, passes, drawn } of images) {
    assert.deepEqual([failed ?? null, errors], [null, []], water)
    assert.deepEqual(drawn, [320, 240], `${water}: half the display's side`)
    assert.ok(passes.length, `${water}: the water is drawn`)
    // Two stones that move, a side each, are drawn from one page.
    const pages = stonesOf().length * (water === 'swum' ? 1 : 2)
    assert.ok(there >= pages, `${water}: every stone is there: ${there}`)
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
