// A moving frame with motion blur opens no compute pass that dispatches nothing (the bench timed
// such a pass with the stamps of an earlier frame), the spread drawn and the temporal pass's
// flatten fused. The image is not compared by digest: a lit world does not draw the same image
// twice (two runs in one process differ); that the blur's commands are unchanged is proved on the
// recorded commands (`webgpuMotionBlur.test.ts`).
//
//   node bench/dawn/proofs.ts tests/gpu/frame/motion-blur-passes.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { SUN } from '../../../bench/runner/lighting/lamps.ts'
import { runOnDawn } from '../../kit/device/onDawn.ts'
import { compiledFrame } from '../../kit/device/frame.ts'
import { MOTION_BLUR_PASS } from '../../../packages/sdk-browser/src/diagnostic/time/stage/passLabels.ts'
import { createWorldEffects } from '../../../packages/sdk-core/src/world/effect/defaultChain.ts'
import { settle } from '../world/proofWorld.ts'
import { FACING, FIXED_EXPOSURE, openFacingWorld } from './facingWorld.ts'

/** Moving frames drawn: the eye slides sideways, so the motion the blur spreads is not zero. */
const FRAMES = 12

/** The compute passes begun on the page's device, each with the dispatches made in it. */
function spyComputePasses() {
  const passes: { label: string; dispatches: number }[] = []
  const encoder = GPUCommandEncoder.prototype
  const begin = encoder.beginComputePass
  encoder.beginComputePass = function (this: GPUCommandEncoder, descriptor) {
    const pass = begin.call(this, descriptor)
    const record = { label: descriptor?.label ?? '', dispatches: 0 }
    passes.push(record)
    for (const name of ['dispatchWorkgroups', 'dispatchWorkgroupsIndirect'] as const) {
      const call = pass[name].bind(pass) as (...a: never[]) => void
      pass[name] = ((...args: never[]) => (record.dispatches++, call(...args))) as never
    }
    return pass
  }
  return { passes, restore: () => void (encoder.beginComputePass = begin) }
}

async function movingFrames() {
  const world = await openFacingWorld('three-stack', {
    ...FIXED_EXPOSURE,
    temporalAntialiasing: true,
    motionBlurScatter: true,
    // The measured world draws the chain it is given: the default one holds the motion blur.
    effects: createWorldEffects(),
  })
  try {
    // Lit by a declared lamp the image is finished, effects included; settled still, then the frames that move.
    world.addLight(SUN)
    assert.ok(await settle(world, FACING), 'the still image never settled')
    const spy = spyComputePasses()
    try {
      for (let k = 1; k <= FRAMES; k++) {
        await compiledFrame(world.gpuDevice)
        const [x, y, z] = FACING.position
        world.render({ ...FACING, position: [x + 0.25 * k, y, z] })
        await world.flush()
      }
    } finally {
      spy.restore()
    }
    return {
      blur: spy.passes.filter((pass) => pass.label === MOTION_BLUR_PASS),
      empty: spy.passes.filter((pass) => !pass.dispatches).map((pass) => pass.label),
    }
  } finally {
    world.dispose()
  }
}

test('a moving frame with motion blur encodes no compute pass without a dispatch', async () => {
  const errors: string[] = []
  const read = await runOnDawn(movingFrames, null, errors)
  assert.deepEqual(errors, [])
  assert.equal(read.blur.length, FRAMES, 'one compute pass of the blur a moving frame')
  assert.deepEqual(read.empty, [], 'every compute pass of the moving frames dispatched')
})
