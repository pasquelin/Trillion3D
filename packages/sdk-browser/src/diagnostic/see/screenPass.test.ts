// A diagnostic view's screen pass is swapped in, never waited for: its program compiles off the
// frame with no image held for it, the image drawn on without the view until it landed; and the
// pass holds no image past its encode.
import test from 'node:test'
import assert from 'node:assert/strict'
import { pipelinesCompiling } from '../../lighting/deferred/compileLedger.ts'
import { gatedDevice } from '../../lighting/deferred/gatedDevice.fixture.ts'
import {
  SCREEN_PASS_VERTEX,
  drawScreenPass,
  screenPassPipeline,
  screenPassReady,
} from './screenPass.ts'

const CODE = `${SCREEN_PASS_VERTEX}
@fragment fn fsWhite()->@location(0) vec4f{ return vec4f(1.0); }`

test('a screen pass holds no image for its program: none drawn while it compiles, it from the image it landed', async () => {
  const { device, land, compiled } = gatedDevice()
  const pipeline = screenPassPipeline(device, 'screen pass test', CODE, 'fsWhite')
  assert.equal(pipelinesCompiling(device), false, 'made: no image waits for it')
  for (let image = 0; image < 3; image++) {
    assert.equal(screenPassReady(pipeline), undefined, `image ${image}: compiling, not drawn`)
    assert.equal(pipelinesCompiling(device), false, `image ${image}: reading it asks nothing`)
  }
  await land()
  assert.ok(screenPassReady(pipeline), 'landed: drawn from this image')
  assert.deepEqual(compiled, { sync: 0, async: 1 }, 'one compile, off the frame')
})

test('a screen pass lets go of the image it drew over once encoded: its record outlives the session', () => {
  const passes: GPURenderPassDescriptor[] = []
  const pass = { setViewport() {}, setPipeline() {}, setBindGroup() {}, draw() {}, end() {} }
  const encoder = {
    beginRenderPass: (descriptor: GPURenderPassDescriptor) => (passes.push(descriptor), pass),
  } as unknown as GPUCommandEncoder
  const target = {} as GPUTextureView
  drawScreenPass(encoder, 'screen pass test', {} as GPURenderPipeline, target, [])
  const [drawn] = [...passes[0]!.colorAttachments]
  assert.equal(drawn?.view, undefined, 'the display image not held past the pass')
})
