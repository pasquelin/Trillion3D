// Water with nothing behind it but the sky (#1819), on the device a page is granted (`skyWaterPage.ts`): under a sky, clouds, a height
// fog, that fog scattered in the image, the haze marched on the surfaces and the light shafts over kilometres of water, the water differs
// from the view without it, its opaque layer shows its colour, the sky over the horizon does not change, and clear water shows the sky itself.
// The same over a floor is the witness. With `TRILLION3D_WATER_SHOTS` naming a folder, each image is written there as PNG.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { encodePng } from '../../../packages/sdk-node/src/image/png.mts'
import { soundPageProof } from '../../kit/device/enginePageProof.ts'
import { AIRS, PATCHES, apart, furthest, meanOf } from './skyWaterCases.ts'
import type { run } from './skyWaterPage.ts'

/** The levels, of 255, a surface that shows is at least from the view without it, and two views of one thing are at most apart. */
const SEEN = 12,
  SAME = 3

test('water in front of the sky alone keeps its surface and its opaque layer, and shows the sky through it', async () => {
  const { shown } = (await soundPageProof(
    resolve(import.meta.dirname, 'skyWaterPage.ts'),
    'skyWater',
    'run',
  )) as unknown as Awaited<ReturnType<typeof run>>
  const folder = process.env.TRILLION3D_WATER_SHOTS
  if (folder) {
    mkdirSync(folder, { recursive: true })
    for (const { name, image } of shown)
      writeFileSync(join(folder, `${name}.png`), encodePng(image.w, image.h, image.body, true))
  }
  console.log(shown.map(({ name, ms, frames }) => `${name} ${ms} ms ${frames} images`).join('\n'))
  const read = Object.fromEntries(
    shown.map(({ name, image }) => [
      name,
      { water: meanOf(image, PATCHES.water), sky: meanOf(image, PATCHES.sky) },
    ]),
  )
  console.log(JSON.stringify(read, null, 1))
  const failures: string[] = []
  const hold = (what: string, held: boolean) => void (held || failures.push(what))
  const reads = (scene: string, tail: string) => {
    const at = (water: string) => read[`${scene}-${water}${tail}`]!
    const none = at('none'),
      pure = at('pure'),
      layer = at('layer')
    hold(`${scene}${tail}: the water shows`, apart(pure.water, none.water) >= SEEN)
    const redder = layer.water[0]! - layer.water[2]! - (pure.water[0]! - pure.water[2]!)
    hold(`${scene}${tail}: the layer shows its red`, redder >= SEEN)
    for (const water of ['pure', 'layer', 'clear'])
      hold(
        `${scene}${tail}: the sky beside the ${water} water`,
        apart(at(water).sky, none.sky) <= SAME,
      )
  }
  for (const air of Object.keys(AIRS)) reads(air, '')
  reads('sky', '-floor')
  for (const water of ['none', 'pure'])
    hold(
      `the marched haze keeps the ${water === 'none' ? 'floor' : 'water over it'}`,
      apart(read[`marchedHaze-${water}-floor`]!.water, read[`sky-${water}-floor`]!.water) <= SAME,
    )
  // Clear water shows the sky under every air, whether the scene behind it is fogged or not (`clearFogged`): each pixel, its outline too.
  const imageOf = (name: string) => shown.find((view) => view.name === name)!.image
  for (const view of [...Object.keys(AIRS).map((air) => `${air}-clear`), 'fog-clearFogged']) {
    const { most, pixels } = furthest(imageOf(view), imageOf(`${view.split('-')[0]}-none`), SAME)
    console.log(
      `${view}: at most ${most} from the view without water, ${pixels} pixels past ${SAME}`,
    )
    hold(`${view}: the water shows the sky, ${most} apart, ${pixels} pixels`, most <= SAME)
  }
  const { most: dimmed } = furthest(imageOf('farShafts-unshafted'), imageOf('farShafts-none'), SAME)
  console.log(`the light shafts darken the fog by ${dimmed} at most`)
  hold('the light shafts show', dimmed >= SEEN)
  hold('the clouds show', apart(read['clouds-none']!.sky, read['sky-none']!.sky) >= SAME)
  hold(
    'clear water upright before the sky over the horizon shows it',
    apart(read['sky-upright']!.sky, read['sky-none']!.sky) <= SAME,
  )
  assert.deepEqual(failures, [])
})
