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
// Dots an image, before the bed's history was followed, then now: ripples 656 and 15 (38 allowed), stones that swim 1354 and 94 (298),
// still water 594 and 49 (87). Three causes were left once the history followed the bed. A pixel no sample fell on lost its history as
// soon as it slid (`filterWeights.test.ts`); the dry bank, whose finest detail that cure would blur, keeps `develop`'s weight. The bed a stone left kept the stone's colour, a trail (`moverTrail.test.ts`).
// And each pixel under still water has its samples at places of its own, too few a cycle for the kernel (`bentBed.test.ts`). Between four
// texels an edge of still water shows twice, a rendered pixel apart, at places no jitter moves; so level water
// reads one texel (`waterBedColor`), and ripples, which would skip places of the bed so, read between four.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { encodePng } from '../../../packages/sdk-node/src/image/png.mts'
import { soundPageProof, type PageProofResult } from '../../kit/device/enginePageProof.ts'
import type { Dotted } from './waterDotsPage.ts'
import { stonesOf } from './waterDotsStones.ts'
import type { Shown } from './waterTargetSizePage.ts'

/** The most places that alternate under the water, for one on the dry bank and beside: ripples bend straight edges, and show more of them. */
const MORE = 1.5
const BESIDE = 20
/** The dry bank's dots, by world: the fewest a version of this scene showed (`fewest`), which the places allowed under the water are counted
 *  from at the most, so a bank that shows more allows the water no more; and `develop`'s (`develop`, `b2f24eb67e`), a fifth more of which
 *  this bank may show, as runs of one version differ by it: what the water is given takes nothing from what lies dry. */
const DRY = {
  rippled: { fewest: 12.1, develop: 54.1 },
  still: { fewest: 44.7, develop: 45.7 },
  swum: { fewest: 185.7, develop: 347.2 },
} as const
const DRY_SPREAD = 1.2
/** The most a pixel under still water may change an image over one of the dry bank, levels. */
const SHIMMER = 0.05

/** The display, and the detail shown larger: its corner, its size and how many times. */
const CANVAS = [640, 480] as const
const DETAIL = { at: [130, 230], size: [120, 90], times: 6 } as const

/** The last image of a world written to the folder `TRILLION3D_WATER_DOTS_SHOTS` names, whole and a detail of it; none without one. */
function keep({ water, scale, pixels }: Dotted & Shown) {
  const folder = process.env.TRILLION3D_WATER_DOTS_SHOTS
  if (!folder || !pixels) return
  mkdirSync(folder, { recursive: true })
  const name = `${water}${scale === 1 ? '-full-size' : ''}`
  const { at, size, times } = DETAIL
  const [w, h] = size.map((side) => side * times) as [number, number]
  const detail = Uint8Array.from({ length: w * h * 4 }, (_, i) => {
    const [x, y] = [Math.floor(i / 4) % w, Math.floor(i / 4 / w)]
    const from = [at[0] + Math.floor(x / times), at[1] + Math.floor(y / times)] as const
    return pixels[(from[1] * CANVAS[0] + from[0]) * 4 + (i % 4)]!
  })
  writeFileSync(join(folder, `${name}.png`), encodePng(...CANVAS, Uint8Array.from(pixels), true))
  writeFileSync(join(folder, `${name}-detail.png`), encodePng(w, h, detail, true))
}

test('the bed under rippled water is drawn with no more dots than the dry one, and does not shimmer under still water', async () => {
  const { images = [] } = (await soundPageProof(
    resolve(import.meta.dirname, 'waterDotsPage.ts'),
    'waterDots',
    'run',
  )) as PageProofResult & { images?: (Dotted & Shown)[] }
  images.forEach(keep)
  console.log(JSON.stringify(images.map((image) => ({ ...image, pixels: undefined }))))
  assert.equal(images.length, 5)
  for (const { water, scale, there, failed, errors, passes, drawn } of images) {
    assert.deepEqual([failed ?? null, errors], [null, []], water)
    const sides = CANVAS.map((side) => side * scale)
    assert.deepEqual(drawn, sides, `${water}: ${scale} of the display's side`)
    assert.ok(passes.length, `${water}: the water is drawn`)
    // Two stones that move, a side each, are drawn from one page.
    const pages = stonesOf().length * (water === 'swum' ? 1 : 2)
    assert.ok(there >= pages, `${water}: every stone is there: ${there}`)
  }
  const still = images[1]!
  // The two drawn at the display's own size are told, held to nothing: how near the bound any upscaled image could come.
  for (const { water, wet, dry } of images.filter(({ scale }) => scale < 1)) {
    assert.ok(
      wet.dots <= MORE * Math.min(dry.dots, DRY[water].fewest) + BESIDE,
      `${water}: ${wet.dots} places alternate under the water, ${dry.dots} on the dry bank`,
    )
    assert.ok(
      dry.dots <= DRY_SPREAD * DRY[water].develop,
      `${water}: ${dry.dots} places alternate on the dry bank, ${DRY[water].develop} on develop`,
    )
  }
  assert.ok(
    still.wet.change <= still.dry.change + SHIMMER,
    `a pixel changes by ${still.wet.change} levels an image under still water, ${still.dry.change} on the dry bank`,
  )
})
