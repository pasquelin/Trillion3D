// Thin water shows the traced reflection of what stands over it (`plantedPage.ts`): a red box in still water is red in its
// reflection, by the reflectance of the water at that slant, the bed under it dimmed by as much, and leaves no red with the
// reflection off. A wide red wall, whose reflection crosses the band where the screen's answer to a ray fades out, goes on past it and shows no grain.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { srgbToLinear } from '../../../packages/math/src/color/color.ts'
import { length2 } from '../../../packages/math/src/vector/vector.ts'
import { soundPageProof, type PageProofResult } from '../../kit/device/enginePageProof.ts'
import { BED, BOX, CANVAS, VIEWS, WALL, placeOf } from './plantedCases.ts'
import { pixelOf } from './shownWater.ts'
import type { Shown } from './waterTargetSizePage.ts'

/** The most one pixel of a flat reflection may stand off both its neighbours, display levels. */
const GRAIN = 12

test('thin water reflects the box that stands in it, and nothing with its reflection off', async () => {
  const { images = [] } = (await soundPageProof(
    resolve(import.meta.dirname, 'plantedPage.ts'),
    'planted',
    'reflected',
  )) as PageProofResult & { images?: Shown[] }
  assert.equal(images.length, 4)
  for (const { name, failed, errors, passes } of images) {
    assert.deepEqual([failed ?? null, errors], [null, []], name)
    assert.ok(passes.length, `${name}: the water is drawn`)
  }
  const [box, boxOff, wall] = images as [Shown, Shown, Shown, Shown]

  // The mirror image of the box's front face, a metre up it, and the water's reflectance where the eye's ray meets the surface.
  const height = 1,
    at = placeOf('box', [0, -height, BOX.front]).map(Math.round) as [number, number],
    { eye } = VIEWS.box,
    drop = eye[1] + height,
    slant = drop / length2(drop, eye[2] - BOX.front),
    reflectance = 0.02 + 0.98 * (1 - slant) ** 5
  const linear = (shown: Shown) => pixelOf(shown, ...at).map((c) => srgbToLinear(c / 255))
  // The box itself first: a box that has not landed would read as a reflection that finds nothing.
  const face = placeOf('box', [0, height, BOX.front]).map(Math.round) as [number, number]
  for (const shown of [box, boxOff]) {
    const [red, green] = pixelOf(shown, ...face) as [number, number, number]
    assert.ok(red > 2 * green, `${shown.name}: the box is drawn at ${face}: ${red}, ${green}`)
  }
  const [on, off] = [linear(box), linear(boxOff)]
  console.log(JSON.stringify({ at, reflectance, on, off }))
  assert.ok(Math.abs(off[0]! - BED[0]) < 0.01, `with no reflection the bed shows: ${off}`)
  const want = reflectance * BOX.color[0] + (1 - reflectance) * BED[0]
  assert.ok(Math.abs(on[0]! - want) < 0.3 * want, `the reflection is ${on}, not ${want} of red`)
  assert.ok(on[0]! > 2 * on[1]!, `the reflection is red: ${on}`)
  assert.ok(on[1]! < off[1]!, `the bed under it is dimmed: ${on} against ${off}`)

  // The wall's reflection, from its waterline to the image's bottom.
  const grains: string[] = [],
    line = Math.ceil(placeOf('wall', [0, 0, WALL.front])[1]!) + 4
  for (let y = line; y < CANVAS[1] - 2; y++)
    for (let x = 2; x < CANVAS[0] - 2; x++) {
      const [left, own, right] = [-1, 0, 1].map((k) => pixelOf(wall, x + k, y)[0]!) as [
        number,
        number,
        number,
      ]
      if (Math.min(Math.abs(own - left), Math.abs(own - right)) > GRAIN) grains.push(`(${x}, ${y})`)
    }
  // Past the band where the screen's answer fades out, the wall stands out of the image: the scene's own trace goes on with it.
  const lost = Array.from({ length: CANVAS[1] - 2 - line }, (_, k) => line + k).filter((y) => {
    const [red, green] = pixelOf(wall, CANVAS[0] / 2, y) as [number, number]
    return red < green + 10
  })
  assert.ok(
    lost.length === 0,
    `the wall's reflection stops on ${lost.length} rows, from ${lost[0]}`,
  )
  assert.ok(grains.length === 0, `${grains.length} pixels of grain: ${grains.slice(0, 8)}`)
})
