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
import { GREEN, MAGENTA, type runAfterLamp } from './runtimeSkyPage.ts'
import { maxOf } from '../../../packages/math/src/sequence/lists.ts'
import { rgbAt } from '../rgba.fixture.ts'

type Image = { body: Uint8Array; w: number; h: number }
type Images = Record<'plain' | 'rewritten' | 'moduleMagenta' | 'moduleGreen', Image>

const at = ({ body, w }: Image, x: number, y: number) => rgbAt(body, w, x, y)
const middle = (image: Image) => at(image, image.w >> 1, image.h >> 1)
/** A floor under the roof reads `what`, less than in the open: it reaches it through the probes. */
const throughProbes = (roofed: number[], open: number[], what: string) => {
  assert.ok(roofed[1]! > 0.4 * open[1]!, `${what} reaches it: ${roofed}, ${open}`)
  assert.ok(roofed[1]! < 0.85 * open[1]!, `through the probes: ${roofed}, ${open}`)
}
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

// The faces of the capture drew again for the scene's own light (the surface atlas's work, the histories), each
// breaking the main view, whose histories began again: a dome and a real-time sky light never held, and the light
// never reached the floor. A sun taken away left the probes it had made unworked and read: a real-time sky light that
// came after left the floor black, and a sky light taken away left it lit. Probes of the surface's side alone
// brightened it by half. Probes that did not restart for a dome repainted kept a sixteenth of the last picture.
test('a dome and a real-time sky light, on the default passes, hold, the floor lit by what the dome shows, whatever lit it before', async () => {
  const page = resolve(import.meta.dirname, 'runtimeSkyPage.ts')
  const result = (await runPageProof(page, 'runtimeSky', 'runAfterLamp')) as PageProofResult & {
    images: Record<keyof Awaited<ReturnType<typeof runAfterLamp>>['images'], Image>
  }
  assertSoundProof(result)
  const floors = Object.fromEntries(
    Object.entries(result.images).map(([name, image]) => [name, middle(image)]),
  ) as Record<keyof typeof result.images, number[]>
  console.log(JSON.stringify(floors))
  const {
    alone,
    afterSun,
    repainted,
    repaintedAfterSun,
    movedAfterSun,
    roofed,
    roofedAfterSun,
    allGone,
    dimmedLater,
    dimmedAtOnce,
    dimmedByQuality,
    roofGone,
    given,
    roofedGiven,
    givenAgain,
    givenAtOnce,
    captured,
    roofedCaptured,
    capturedAgain,
    capturedAtOnce,
  } = floors
  const [r, g, b] = alone as [number, number, number]
  assert.ok(g > 20, `the floor is lit: ${alone}`)
  assert.ok(g > r && g > b, `by the green dome: ${alone}`)
  assert.ok(near(afterSun, alone, 4), `after a sun as without: ${afterSun}, ${alone}`)
  assert.ok(
    near(repaintedAfterSun, repainted, 4),
    `the probes follow the dome: ${repaintedAfterSun}, ${repainted}`,
  )
  assert.ok(near(movedAfterSun, alone, 4), `moved, it holds as lit: ${movedAfterSun}, ${alone}`)
  // A sky light rigs the probes as a lamp does: the sky reaches a floor under a roof through them, whatever lit it before.
  assert.ok(roofed[1]! < 0.75 * alone[1]!, `the roof hides the sky: ${roofed}, ${alone}`)
  assert.ok(near(roofedAfterSun, roofed, 6), `as after a sun: ${roofedAfterSun}, ${roofed}`)
  assert.ok(maxOf(allGone) <= 1, `no light, no floor: ${allGone}`)
  // The sky light's own changes reach the probes: its intensity, under the four times that discards them, its going, a
  // cube that lands after they began, another given, and a captured scene.
  assert.ok(near(dimmedLater, dimmedAtOnce, 2), `dimmed: ${dimmedLater}, ${dimmedAtOnce}`)
  assert.ok(dimmedLater[1]! < 0.9 * roofed[1]!, `it did dim: ${dimmedLater}, ${roofed}`)
  assert.ok(
    near(dimmedByQuality, dimmedAtOnce, 2),
    `by quality: ${dimmedByQuality}, ${dimmedAtOnce}`,
  )
  assert.ok(maxOf(roofGone) <= 1, `gone, it lights nothing: ${roofGone}`)
  throughProbes(roofedGiven, given, 'a given cube')
  assert.ok(near(givenAgain, givenAtOnce, 4), `another cube: ${givenAgain}, ${givenAtOnce}`)
  assert.ok(captured[1]! > 40 && captured[1]! > captured[2]!, `of the green dome: ${captured}`)
  throughProbes(roofedCaptured, captured, 'a captured scene')
  assert.ok(
    near(capturedAgain, capturedAtOnce, 2),
    `a capture that lands on a still world: ${capturedAgain}, ${capturedAtOnce}`,
  )
})

// The page gives a cube by the scene's own direction, +y up; it was read in the cube's frame, whose third axis is up: a floor lit by the +z face,
// a mirror facing the horizon showing the +y one.
test('a given cube is read by the scene’s direction: a floor looks at its +y face, a mirror at the side it faces', async () => {
  const page = resolve(import.meta.dirname, 'runtimeSkyPage.ts')
  const result = (await runPageProof(page, 'runtimeSky', 'runGivenCube')) as PageProofResult & {
    images: Record<'held' | 'past', Image>
  }
  assertSoundProof(result)
  for (const [name, given] of Object.entries(result.images)) {
    const y = given.h >> 1
    const matte = at(given, given.w >> 2, y),
      mirror = at(given, (given.w * 3) >> 2, y)
    console.log(JSON.stringify({ name, matte, mirror }))
    const [r, g, b] = matte as [number, number, number]
    assert.ok(r > 1.5 * g && r > 1.5 * b, `${name}: the matte floor looks up, at red: ${matte}`)
    const [mr, mg, mb] = mirror as [number, number, number]
    assert.ok(
      mg > 1.5 * mr && mg > 1.5 * mb,
      `${name}: the mirror looks toward -z, at green: ${mirror}`,
    )
  }
})
