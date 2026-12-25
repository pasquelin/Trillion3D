// What stands in clear water or before it keeps its outline where the image is drawn below its display (#1774): a rock that comes out of the
// water, a board before it, a pane, layers that add light, multiply it or take it away, a coloured glass. The water tells the temporal pass
// where it read its bed, off the pixel's centre, and the pass once took the colours of what stands beside from there too, half a rendered
// pixel aside. Each side of each plate, against the same view drawn at the display's own size: taken aside, a side lay 3.5 to 17 levels off
// it; at the pixel's centre, 1 to 1.6. And the places that alternate, beside each plate and within it, no more than `develop` showed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { encodePng } from '../../../packages/sdk-node/src/image/png.mts'
import { soundPageProof, type PageProofResult } from '../../kit/device/enginePageProof.ts'
import { alternates } from '../../kit/dots.ts'
import { bandsOf, type Bed, CANVAS, PLATES, SIDES } from './waterOutlineCases.ts'
import type { Shown } from './waterTargetSizePage.ts'

type Bands = ReturnType<typeof bandsOf>
type Image = Shown & { bed: Bed; scale: number }

/** The most a band five display pixels wide along a side may lie off the full-size one, levels, on the mean. */
const OFF = 2
/** The places that alternate over the striped bed on `develop` (6c70e0a8db), which reads the bed between four texels: beside each plate, then
 *  within it. */
const DEVELOP: Record<string, readonly [number, number]> = {
  rock: [123, 0],
  board: [281, 0],
  pane: [72, 0],
  glow: [102, 148],
  filter: [54, 0],
  shade: [66, 0],
  glass: [58, 43],
}
/** The places a play moves such a count by. */
const PLAY = 10
/** The levels a place that alternates stands off both its neighbours by. */
const DOT_LEVELS = 8

const keep = ({ bed, scale, pixels }: Image) => {
  const folder = process.env.TRILLION3D_WATER_DOTS_SHOTS
  if (!folder || !pixels) return
  mkdirSync(folder, { recursive: true })
  writeFileSync(
    join(folder, `outline-${bed}-${scale}.png`),
    encodePng(...CANVAS, Uint8Array.from(pixels), true),
  )
}

test('a rock that comes out of clear water, a board and a pane before it keep their outline', async () => {
  const { images = [] } = (await soundPageProof(
    resolve(import.meta.dirname, 'waterOutlinePage.ts'),
    'waterOutline',
    'run',
  )) as PageProofResult & { images?: Image[] }
  images.forEach(keep)
  for (const { bed, scale, failed, errors, passes, drawn } of images) {
    assert.deepEqual([failed ?? null, errors], [null, []], bed)
    const sides = CANVAS.map((side) => side * scale)
    assert.deepEqual(drawn, sides, `${bed}: ${scale} of the display's side`)
    assert.ok(passes.length, `${bed}: the water is drawn`)
  }
  const green = (bed: Bed, scale: number) => {
    const { pixels } = images.find((image) => image.bed === bed && image.scale === scale)!
    return (i: number) => pixels![i * 4 + 1]!
  }
  const [small, full] = [green('plain', 0.5), green('plain', 1)]
  const striped = green('striped', 0.5)
  const dotsIn = (pixels: number[]) =>
    pixels.filter(
      (i) =>
        alternates((k) => striped(i + k), DOT_LEVELS) ||
        alternates((k) => striped(i + k * CANVAS[0]), DOT_LEVELS),
    ).length
  const told = PLATES.map((plate) => {
    const [edge, beside, within] = [
      [-2.5, 2.5],
      [1, 5],
      [-20, -3],
    ].map(([from, to]) => bandsOf(plate, from!, to!)) as [Bands, Bands, Bands]
    // The rock's bottom stands under the water.
    const sides = SIDES.filter((side) => plate.name !== 'rock' || side !== 'bottom')
    return {
      name: plate.name,
      off: sides.map(
        (side) =>
          edge[side].reduce((sum, i) => sum + Math.abs(small(i) - full(i)), 0) / edge[side].length,
      ),
      dots: dotsIn(sides.flatMap((side) => beside[side])),
      within: dotsIn(sides.flatMap((side) => within[side])),
    }
  })
  console.log(JSON.stringify(told))
  for (const { name, off, dots, within } of told) {
    const [beside, inside] = DEVELOP[name]!
    assert.ok(
      dots <= beside + PLAY,
      `${name}: ${dots} places alternate beside it, ${beside} on develop`,
    )
    assert.ok(within <= inside + PLAY, `${name}: ${within} within it, ${inside} on develop`)
    off.forEach((levels, k) =>
      assert.ok(levels <= OFF, `${name}, ${SIDES[k]}: ${levels} levels off the full-size outline`),
    )
  }
})
