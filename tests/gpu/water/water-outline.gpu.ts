// What stands in clear water or before it keeps its outline where the image is drawn below its display (#1774): a rock that comes out of the
// water, a board before it, a pane, layers that add light, multiply it or take it away, a coloured glass. The water tells the temporal pass
// where it read its bed, off the pixel's centre, and the pass once took the colours of what stands beside from there too, half a rendered
// pixel aside. Each side of each plate, against the same view drawn at the display's own size: taken aside, a side lay 3.5 to 17 levels off
// it; at the pixel's centre, 1 to 1.6. And the places that alternate, beside each plate, within it and where it hides the bed the bent ray
// aims at, no more than `develop` showed: beside the rock such a band stood in teeth, 151 places for 133.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { encodePng } from '../../../packages/sdk-node/src/image/png.mts'
import { soundPageProof, type PageProofResult } from '../../kit/device/enginePageProof.ts'
import { alternates } from '../../kit/dots.ts'
import { bandsOf, type Bed, boxOf, CANVAS, HIDDEN, PLATES, SIDES } from './waterOutlineCases.ts'
import type { Shown } from './waterTargetSizePage.ts'

type Bands = ReturnType<typeof bandsOf>
type Image = Shown & { bed: Bed; scale: number }

/** The most a band five display pixels wide along a side may lie off the full-size one, levels, on the mean. */
const OFF = 2
/** The places that alternate over the striped bed on `develop` (6c70e0a8db), which reads the bed between four texels, three plays of it: the
 *  middle count and how far apart the least and the most lie, all that a play moves it by. Beside each plate, then within it. */
type Count = readonly [middle: number, spread: number]
const NONE: Count = [0, 0]
const DEVELOP: Record<string, readonly [beside: Count, within: Count]> = {
  rock: [[127, 2], NONE],
  board: [[284, 1], NONE],
  pane: [[73, 4], NONE],
  glow: [
    [97, 4],
    [150, 4],
  ],
  filter: [[56, 13], NONE],
  shade: [[62, 13], NONE],
  glass: [
    [56, 4],
    [50, 6],
  ],
}
/** The same where a plate hides the bed the ray aims at (`HIDDEN`). */
const DEVELOP_HIDDEN: Record<string, Count> = {
  'rock, left band': [133, 7],
  'rock, right band': [241, 13],
  'rock, fold': [1203, 32],
  'board, left band': [342, 14],
  'board, right band': [520, 31],
  'board, fold': [2524, 56],
}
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
  const hidden = Object.entries(HIDDEN).map(([name, box]) => ({ name, dots: dotsIn(boxOf(box)) }))
  console.log(JSON.stringify(hidden))
  const noMore = (where: string, dots: number, [middle, spread]: Count) =>
    assert.ok(
      dots <= middle + spread,
      `${where}: ${dots} places alternate, ${middle} and ${spread} more at the most on develop`,
    )
  for (const { name, dots } of hidden) noMore(name, dots, DEVELOP_HIDDEN[name]!)
  for (const { name, off, dots, within } of told) {
    const [beside, inside] = DEVELOP[name]!
    noMore(`beside the ${name}`, dots, beside)
    noMore(`within the ${name}`, within, inside)
    off.forEach((levels, k) =>
      assert.ok(levels <= OFF, `${name}, ${SIDES[k]}: ${levels} levels off the full-size outline`),
    )
  }
})
