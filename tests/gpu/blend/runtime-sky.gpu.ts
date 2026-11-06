// A dome worn with a sky material the page made (`material.meshBasic({ sky: true, map })`): drawn by
// the sky pass behind the box, its picture followed when the page rewrites it, the atmosphere drawing
// none of its own there, and the sky light's real-time capture lighting the box with what it shows.
//
//   node bench/dawn/proofs.ts tests/gpu/blend/runtime-sky.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  assertSoundProof,
  runPageProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'
import { GREEN, MAGENTA } from './runtimeSkyPage.ts'

type Image = { body: Uint8Array; w: number; h: number }
type Images = Record<'plain' | 'rewritten' | 'moduleMagenta' | 'moduleGreen', Image>

const at = ({ body, w }: Image, x: number, y: number) => [
  ...body.subarray((y * w + x) * 4, (y * w + x) * 4 + 3),
]
const middle = (image: Image) => at(image, image.w >> 1, image.h >> 1)
const near = (seen: number[], want: readonly number[], slack: number) =>
  seen.every((value, c) => Math.abs(value - want[c]!) <= slack)

test('a sky material the page made is drawn as a sky, live', async () => {
  const page = resolve(import.meta.dirname, 'runtimeSkyPage.ts')
  const result = (await runPageProof(page, 'runtimeSky')) as PageProofResult & {
    images: Images
  }
  assertSoundProof(result)
  const { images } = result
  const corner = (image: Image) => at(image, 4, 4)
  const report = Object.fromEntries(
    Object.entries(images).map(([name, image]) => [
      name,
      { corner: corner(image), box: middle(image) },
    ]),
  )
  console.log(JSON.stringify(report))
  assert.ok(near(corner(images.plain), GREEN, 40), 'the dome behind, opaque whatever its opacity')
  assert.ok(!near(middle(images.plain), GREEN, 40), 'the box in front of it')
  assert.ok(near(corner(images.rewritten), MAGENTA, 40), 'the picture followed')
  assert.ok(
    near(corner(images.moduleMagenta), MAGENTA, 4),
    'the atmosphere draws none of its own there, and its haze lies on no dome',
  )
  assert.ok(near(corner(images.moduleGreen), GREEN, 4), 'the picture followed under the module')
  // The sky light reads the dome, whole once the world holds: the white box leans to the colour it shows.
  const [mr, mg] = middle(images.moduleMagenta),
    [gr, gg] = middle(images.moduleGreen)
  assert.ok(mr! > mg!, `under the magenta dome, the box leans to it: ${mr} red, ${mg} green`)
  assert.ok(gg! > gr!, `under the green dome, the box leans to it: ${gr} red, ${gg} green`)
})

// The faces of the capture drew again for the scene's own light (the surface cache's work, the histories), each
// breaking the main view, whose histories began again: a dome and a real-time sky light never held, and the light
// never reached the floor. A sun taken away left the probes it had made unworked and read: a real-time sky light that
// came after left the floor black, and a sky light taken away left it lit. Probes of the surface's side alone
// brightened it by half. Probes that did not restart for a dome repainted kept a sixteenth of the last picture.
test('a dome and a real-time sky light, on the default passes, hold, the floor lit by what the dome shows, whatever lit it before', async () => {
  const page = resolve(import.meta.dirname, 'runtimeSkyPage.ts')
  const result = (await runPageProof(page, 'runtimeSky', 'runAfterLamp')) as PageProofResult & {
    images: Record<'alone' | 'afterSun' | 'repainted' | 'repaintedAfterSun' | 'allGone', Image>
  }
  assertSoundProof(result)
  const alone = middle(result.images.alone),
    afterSun = middle(result.images.afterSun),
    repainted = middle(result.images.repainted),
    repaintedAfterSun = middle(result.images.repaintedAfterSun),
    allGone = middle(result.images.allGone)
  console.log(JSON.stringify({ alone, afterSun, repainted, repaintedAfterSun, allGone }))
  const [r, g, b] = alone as [number, number, number]
  assert.ok(g > 20, `the floor is lit: ${alone}`)
  assert.ok(g > r && g > b, `by the green dome: ${alone}`)
  assert.ok(near(afterSun, alone, 4), `after a sun as without: ${afterSun}, ${alone}`)
  assert.ok(
    near(repaintedAfterSun, repainted, 4),
    `the probes follow the dome: ${repaintedAfterSun}, ${repainted}`,
  )
  assert.ok(Math.max(...allGone) <= 1, `no light, no floor: ${allGone}`)
})
