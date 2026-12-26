// What stands in clear water or before it keeps its outline where the image is drawn below its display (#1774): a rock that comes out of the
// water, a board before it, a pane, layers that add light, multiply it or take it away, a coloured glass. The water tells the temporal pass
// where it read its bed, off the pixel's centre, and the pass once took the colours of what stands beside from there too, half a rendered
// pixel aside. Each side of each plate, against the same view drawn at the display's own size: taken aside, a side lay 3.5 to 17 levels off
// it; at the pixel's centre, 1 to 1.6. And the places that alternate, beside each plate, within it and where it hides the bed the bent ray
// aims at, no more than `develop` showed: beside the rock such a band stood in teeth, 151 places for 133. The same for a camera that
// leans and under strong ripples. And a lens that bends the scene: its lines waved, 11.9 levels off the full-size view for 9.1.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { encodePng } from '../../../packages/sdk-node/src/image/png.mts'
import { soundPageProof, type PageProofResult } from '../../kit/device/enginePageProof.ts'
import {
  bandsOf,
  type Bed,
  boxOf,
  CANVAS,
  dotsIn,
  HIDDEN,
  LENS_BOX,
  PLATES,
  ROLL,
  SIDES,
} from './waterOutlineCases.ts'
import type { Shown } from './waterTargetSizePage.ts'

type Bands = ReturnType<typeof bandsOf>
type Zone = { name: string; dots: number; change: number }
type Image = Shown & { bed: Bed; scale: number; copy: number; zones?: Zone[] }

/** The most a band five display pixels wide along a side may lie off the full-size one, levels, on the mean. */
const OFF = 2
/** The most places that alternate on `develop` (74c8dcdd84), which reads the bed between four texels, over nine plays: a play moves
 *  its counts by 1 to 19. Over the striped bed, beside each plate, then within it. */
const DEVELOP: Record<string, readonly [beside: number, within: number]> = {
  rock: [131, 0],
  board: [289, 0],
  pane: [77, 1],
  glow: [102, 160],
  filter: [65, 0],
  shade: [66, 0],
  glass: [60, 54],
}
/** The same where a plate hides the bed the ray aims at (`HIDDEN`), five plays: seen upright, then by a camera that leans on its
 *  side. Then under strong ripples, three plays: an image, and how far it lies off the same instant drawn at full size till it is
 *  whole, levels, on the mean. */
type Hidden = { upright: number; rolled: number; rippled: number; off: number }
const DEVELOP_HIDDEN: Record<string, Hidden> = {
  'rock, left band': { upright: 136, rolled: 155, rippled: 136, off: 33.6 },
  'rock, right band': { upright: 251, rolled: 350, rippled: 412, off: 26.7 },
  'rock, fold': { upright: 1216, rolled: 968, rippled: 494, off: 30.1 },
  'board, left band': { upright: 342, rolled: 244, rippled: 133, off: 25.9 },
  'board, right band': { upright: 551, rolled: 564, rippled: 326, off: 22.9 },
  'board, fold': { upright: 2536, rolled: 1490, rippled: 606, off: 23.2 },
}
/** How far the striped bed seen through the lens (`LENS`) lies off the full-size one on `develop`, levels: 9.05 to 9.09. */
const DEVELOP_LENS = 9.1
/** Of the pixels about the sides of a dark plate before a bed under strong ripples, those on its other side at full size: the most on
 *  `develop`, three plays. Carried by the bed, the outlines waved: 315 to 317. The coloured glass has no
 *  bound here: the striped bed seen through it lies about `DARK` itself, so its count tells the stripes, not its sides. */
const DEVELOP_EDGES: Record<string, number> = { filter: 47, shade: 54 }
/** How many more of them a play may show under ripples that rush than one whose history follows the surface: a play moves its counts so. */
const RUSHED_MORE = 10
/** The level a dark plate lies under, and the bed over. */
const DARK = 70
const keep = ({ bed, scale, copy, pixels }: Image) => {
  const folder = process.env.TRILLION3D_WATER_DOTS_SHOTS
  if (!folder || !pixels) return
  mkdirSync(folder, { recursive: true })
  writeFileSync(
    join(folder, `outline-${bed}-${scale}${copy > 1 ? `-copy${copy}` : ''}.png`),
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
  for (const { bed, scale, copy, failed, errors, passes, drawn } of images) {
    assert.deepEqual([failed ?? null, errors], [null, []], bed)
    const sides = CANVAS.map((side) => side * scale)
    assert.deepEqual(drawn, sides, `${bed}: ${scale} of the display's side, ${copy}`)
    assert.ok(passes.length, `${bed}: the water is drawn`)
  }
  const imageOf = (bed: Bed, scale: number, copy = 1) =>
    images.find((image) => image.bed === bed && image.scale === scale && image.copy === copy)!
  const green = (bed: Bed, scale: number, copy = 1) => {
    const { pixels } = imageOf(bed, scale, copy)
    return (i: number) => pixels![i * 4 + 1]!
  }
  const [small, full] = [green('plain', 0.5), green('plain', 1)]
  const striped = imageOf('striped', 0.5).pixels!
  /** How far `one` lies off `other` over `pixels`, levels, on the mean. */
  const apart = (
    one: (i: number) => number,
    other: (i: number) => number,
    pixels: readonly number[],
  ) => pixels.reduce((sum, i) => sum + Math.abs(one(i) - other(i)), 0) / pixels.length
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
      off: sides.map((side) => apart(small, full, edge[side])),
      dots: dotsIn(
        striped,
        sides.flatMap((side) => beside[side]),
      ),
      within: dotsIn(
        striped,
        sides.flatMap((side) => within[side]),
      ),
    }
  })
  console.log(JSON.stringify(told))
  const zonesOf = (bed: Bed, roll: number) =>
    Object.entries(HIDDEN).map(([name, box]) => ({
      name,
      dots: dotsIn(imageOf(bed, 0.5).pixels!, boxOf(box, roll)),
    }))
  const hidden = zonesOf('striped', 0)
  const rolled = zonesOf('rolled', ROLL)
  const rippled = imageOf('rippled', 0.5).zones!.map((zone, k) => ({
    ...zone,
    truly: imageOf('rippled', 1).zones![k]!.change,
    off: apart(green('rippled', 0.5), green('rippled', 1), boxOf(HIDDEN[zone.name]!)),
  }))
  const strays = (bed: Bed, copy: number, whole: Bed) => {
    const [bent, truly] = [green(bed, 0.5, copy), green(whole, 1)]
    return PLATES.filter(({ name }) => name in DEVELOP_EDGES).map((plate) => ({
      ...{ name: plate.name, copy },
      strays: Object.values(bandsOf(plate, -4, 4))
        .flat()
        .filter((i) => bent(i) < DARK !== truly(i) < DARK).length,
    }))
  }
  const edges = [1, 2].flatMap((copy) => strays('rippled', copy, 'rippled'))
  const [rushed, unfollowed] = (['rushed', 'unfollowed'] as const).map((bed) =>
    strays(bed, 1, 'rushed'),
  )
  const seen = boxOf(LENS_BOX)
  const lens = {
    off: apart(green('striped', 0.5), green('striped', 1), seen),
    dots: dotsIn(striped, seen),
  }
  console.log(JSON.stringify({ hidden, rolled, rippled, lens, edges, rushed, unfollowed }))
  const noMore = (where: string, dots: number, most: number) =>
    assert.ok(dots <= most, `${where}: ${dots} places alternate, ${most} at the most on develop`)
  const nearer = (where: string, levels: number, most: number) =>
    assert.ok(levels <= most, `${where}: ${levels} levels off the full-size image, ${most} allowed`)
  hidden.forEach(({ name, dots }, k) => {
    const most = DEVELOP_HIDDEN[name]!
    noMore(name, dots, most.upright)
    noMore(`${name}, leaning`, rolled[k]!.dots, most.rolled)
    noMore(`${name}, rippled`, rippled[k]!.dots, most.rippled)
    nearer(`${name}, rippled`, rippled[k]!.off, most.off)
  })
  nearer('through the lens', lens.off, DEVELOP_LENS)
  for (const { name, copy, strays } of edges)
    assert.ok(
      strays <= DEVELOP_EDGES[name]!,
      `${name}, rippled, copy ${copy}: ${strays} pixels off its outline`,
    )
  rushed!.forEach(({ name, strays }, k) => {
    const surface = unfollowed![k]!.strays
    assert.ok(
      strays <= surface + RUSHED_MORE,
      `${name}, under rushed ripples: ${strays} pixels off its outline, ${surface} with a history that follows the surface`,
    )
  })
  for (const { name, off, dots, within } of told) {
    const [beside, inside] = DEVELOP[name]!
    noMore(`beside the ${name}`, dots, beside)
    noMore(`within the ${name}`, within, inside)
    off.forEach((levels, k) => nearer(`${name}, ${SIDES[k]}`, levels, OFF))
  }
})
