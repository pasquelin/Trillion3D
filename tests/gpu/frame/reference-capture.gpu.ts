// The reference capture on the device (`referenceCapture.ts`): a lit still view, held, is captured
// twice as whole frames shifted over the pixel (`reference: { factor: 2 }`), and the two images are
// the same, 0 px apart. Against the frame the view shows, the reference differs at the edges it
// antialiases and not on the faces: the samples are a cell grid over the pixel, not a blur.
//
//   node bench/dawn/proofs.ts tests/gpu/frame/reference-capture.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { SUN } from '../../../bench/runner/lighting/lamps.ts'
import { runOnDawn } from '../../kit/device/onDawn.ts'
import { compareImages } from '../../../packages/sdk-core/src/diagnostic/compareImages.ts'
import { settle } from '../world/proofWorld.ts'
import { FACING, openFacingWorld } from './facingWorld.ts'

async function images() {
  const world = await openFacingWorld('three-stack', { reference: { factor: 2 } })
  try {
    world.addLight(SUN)
    if ((await settle(world, FACING)) === null) throw new Error('the lit view never settled')
    const shown = new Uint8Array(await world.engine.capture())
    const first = new Uint8Array(await world.capture())
    const second = new Uint8Array(await world.capture())
    return { shown, first, second, mode: world.reference }
  } finally {
    world.dispose()
  }
}

test('two reference captures of one still view are the same image, antialiased at its edges', async () => {
  const errors: string[] = []
  const { shown, first, second, mode } = await runOnDawn(images, null, errors)
  assert.deepEqual(errors, [])
  assert.equal(compareImages(first, second).differentPixels, 0, 'two captures, 0 px apart')
  assert.equal(mode?.samples, 4)
  assert.deepEqual(mode?.last, { holdFrames: mode?.last?.holdFrames, samples: 4 })
  const apart = compareImages(first, shown).differentPixels
  console.log(JSON.stringify({ apart, of: first.length / 4, holdFrames: mode?.last?.holdFrames }))
  assert.ok(apart > 0, 'the edges are antialiased')
  assert.ok(apart < first.length / 4 / 4, 'the faces are the frame the view shows')
})
