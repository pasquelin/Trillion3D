// A held WebGPU frame shows the composed image unchanged (`facingWorld.ts`, the `three-stack`
// golden): unlit, then lit by the bench sun — the display chain's filmic curve then applies —, the
// image is settled, then three held frames in a row follow. What the canvas holds is the display
// image byte for byte (`capture()`, the engine's readback of it): presenting it neither encodes nor
// tone-maps it a second time. And each held frame leaves both the canvas and the capture as the
// complete frame left them: a held frame draws nothing of the scene and puts back nothing else. The
// lit case again on a canvas that hands its texture as a browser does: the view rests there too.
//
// Then on a canvas that hands its texture as a browser does — a new one, cleared, each animation
// frame (`browserCanvasPage.ts`) —, where a frame that takes it and draws nothing shows black, the
// canvas shows the last whole image at every frame: a frame dropped on the translucent object
// shadows' table after it took the texture, and the frames held on the table's answer after it;
// and, around a view placed on the canvas, in frames where the main view takes no texture.
//
//   node bench/dawn/proofs.ts tests/gpu/frame/held-frame-colour.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { SUN } from '../../../bench/runner/lighting/lamps.ts'
import { runOnDawn } from '../../kit/device/onDawn.ts'
import { animationFrame } from '../../kit/device/frame.ts'
import { canvasImage } from '../../kit/device/patternImage.ts'
import {
  assertSoundProof,
  runPageProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'
import { compareImages } from '../../../packages/sdk-core/src/diagnostic/compareImages.ts'
import { settle } from '../world/proofWorld.ts'
import { FACING, FIXED_EXPOSURE, openFacingWorld } from './facingWorld.ts'
import type { GlassPlay, Shown, SplitPlay } from './browserCanvasPage.ts'
import type { FakeCanvas } from '../../../bench/dawn/page/canvas.ts'

/** One case, `name`: the settled frame's canvas and capture, then each held frame's, and whether
 *  each of those frames was held. */
async function heldCase(
  world: Awaited<ReturnType<typeof openFacingWorld>>,
  lit: boolean,
  name = lit ? 'lit' : 'unlit',
) {
  if (lit) world.addLight(SUN)
  const settled = (await settle(world, FACING)) !== null
  const complete = {
    canvas: await canvasImage(world),
    capture: new Uint8Array(await world.capture()),
  }
  const held = []
  for (let i = 0; i < 3; i++) {
    await animationFrame()
    const { frameHeld } = world.render(FACING)
    await world.flush()
    held.push({
      frameHeld: frameHeld === true,
      canvas: await canvasImage(world),
      capture: new Uint8Array(await world.capture()),
    })
  }
  return { name, settled, complete, held }
}

/** The unlit and lit cases on the bench's canvas, then the lit one again on a canvas that hands
 *  its texture as a browser does — a new one each animation frame (`freshTextureEachFrame`) —: a
 *  still view comes to rest there too, its held frames taking none, the canvas showing the settled
 *  image. */
async function cases() {
  const read: Awaited<ReturnType<typeof heldCase>>[] = []
  const world = await openFacingWorld('three-stack', FIXED_EXPOSURE)
  try {
    read.push(await heldCase(world, false), await heldCase(world, true))
  } finally {
    world.dispose()
  }
  const browserLike = await openFacingWorld('three-stack', FIXED_EXPOSURE)
  ;(browserLike.canvas as unknown as FakeCanvas).freshTextureEachFrame = true
  try {
    read.push(await heldCase(browserLike, true, 'lit, browser-like canvas'))
  } finally {
    browserLike.dispose()
  }
  return read
}

/** Distinct RGBA values of an image: one value only would hide a re-encode. */
const values = (image: Uint8Array) => {
  const seen = new Set<number>()
  for (let i = 0; i < image.length; i += 4)
    seen.add(((image[i] << 16) | (image[i + 1] << 8) | image[i + 2]) * 256 + image[i + 3])
  return seen.size
}

test('a held WebGPU frame shows the composed image unchanged, lit and unlit', async () => {
  const errors: string[] = []
  const read = await runOnDawn(cases, null, errors)
  assert.deepEqual(errors, [])
  for (const { name, settled, complete, held } of read) {
    console.log(
      JSON.stringify({
        name,
        settled,
        values: values(complete.capture),
        presented: compareImages(complete.canvas, complete.capture).differentPixels,
        held: held.map((frame) => [
          frame.frameHeld,
          compareImages(frame.canvas, complete.canvas).differentPixels,
          compareImages(frame.capture, complete.capture).differentPixels,
        ]),
      }),
    )
    assert.ok(settled, `${name}: the image never settled`)
    assert.ok(values(complete.capture) > 2, `${name}: the image holds too few values to prove it`)
    assert.equal(
      compareImages(complete.canvas, complete.capture).differentPixels,
      0,
      `${name}: the canvas does not hold the display image byte for byte`,
    )
    for (const [rank, frame] of held.entries()) {
      assert.ok(frame.frameHeld, `${name}: frame ${rank} after the settled one was not held`)
      assert.equal(
        compareImages(frame.canvas, complete.canvas).differentPixels,
        0,
        `${name}: held canvas ${rank}`,
      )
      assert.equal(
        compareImages(frame.capture, complete.capture).differentPixels,
        0,
        `${name}: held capture ${rank}`,
      )
    }
  }
})

/** The page of the cases on a canvas that hands its texture as a browser does. */
const BROWSER_CANVAS = resolve(import.meta.dirname, 'browserCanvasPage.ts')

/** The play `method` of that page, checked sound: no error, its device's included. */
async function browserCanvasPlay<R>(method: 'glass' | 'split') {
  const result = await runPageProof(BROWSER_CANVAS, 'browserCanvas', method)
  assertSoundProof(result)
  return result as PageProofResult & R
}

/** At every frame of a play the canvas is never black and shows the image last submitted, `where`
 *  naming what the frame drew. */
function assertShown<F extends Shown>(frames: readonly F[], where: (frame: F) => string) {
  for (const [at, frame] of frames.entries()) {
    assert.ok(frame.lit > 0, `frame ${at}${where(frame)}: the canvas is black`)
    assert.equal(frame.differ, 0, `frame ${at}${where(frame)}: not the image last submitted`)
  }
}

test('a frame dropped on the translucent object shadows’ table after it took a browser-like canvas’s texture, and the frames held on the table, show the last image', async () => {
  const { before, dropped, answered, frames } = await browserCanvasPlay<GlassPlay>('glass')
  console.log(
    JSON.stringify({
      name: 'glass',
      before,
      dropped,
      answered,
      heldOnTable: frames.filter(({ heldOn }) => heldOn === 'translucent object shadow table')
        .length,
      frames: frames.map(({ verdict, heldOn, lit, differ }) => [verdict, heldOn, lit, differ]),
    }),
  )
  assert.equal(before, false, 'the table was made before the glass joined')
  // The drop is read from the table made in the encode of the image that asked it: no verdict,
  // metric or record of the engine names a dropped image.
  assert.ok(dropped >= 0, 'no image asked for the table: none was dropped on it')
  assert.ok(
    answered >= 0,
    'every frame after the table was made was held on its answer: it was never answered',
  )
  assertShown(frames, ({ heldOn }) => (heldOn ? ` (held on ${heldOn})` : ''))
})

test('a view placed on a browser-like canvas, drawn in frames where the main view takes no texture, has the main image around it at every frame', async () => {
  const { held, frames } = await browserCanvasPlay<SplitPlay>('split')
  console.log(
    JSON.stringify({
      name: 'split',
      held,
      frames: frames.map(({ main, lit, differ }) => [main, lit, differ]),
    }),
  )
  assert.ok(held, 'the main view never held')
  assertShown(frames, ({ main }) =>
    main ? ', around the placed view' : ', placed view alone, around it',
  )
})
