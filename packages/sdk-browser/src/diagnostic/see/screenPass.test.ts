// A diagnostic view's screen pass is swapped in, never waited for: its program compiles off the
// frame with no image held for it, the image drawn on without the view until it landed, and its
// landing tells the frame gate once (`followLanding`, `CAUSE.programLanded`), so a view at rest is
// drawn again with it; and the pass holds no image past its encode. Mutant: `screenPassReady` a
// pure read, which tells no gate — a view whose program lands at rest keeps the image without it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { pipelinesCompiling } from '../../lighting/deferred/compileLedger.ts'
import { gatedDevice } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { CAUSE } from '../why/names.ts'
import {
  SCREEN_PASS_VERTEX,
  drawScreenPass,
  screenPassPipeline,
  screenPassReady,
} from './screenPass.ts'

const CODE = `${SCREEN_PASS_VERTEX}
@fragment fn fsWhite()->@location(0) vec4f{ return vec4f(1.0); }`

/** A frame gate that keeps the causes it is told. */
const tellingGate = () => {
  const told: number[] = []
  return { told, resourcesChanged: (cause: number) => void told.push(cause) }
}

test('a screen pass holds no image for its program: none drawn while it compiles, it from the image it landed, which its landing tells the gate once', async () => {
  const { device, land, compiled } = gatedDevice()
  const gate = tellingGate()
  const pipeline = screenPassPipeline(device, 'screen pass test', CODE, 'fsWhite')
  assert.equal(pipelinesCompiling(device), false, 'made: no image waits for it')
  for (let image = 0; image < 3; image++) {
    const read = screenPassReady(device, pipeline, gate)
    assert.equal(read, undefined, `image ${image}: compiling, not drawn`)
    assert.equal(pipelinesCompiling(device), false, `image ${image}: reading it asks nothing`)
  }
  assert.deepEqual(gate.told, [], 'nothing told while it compiles')
  await land()
  assert.deepEqual(gate.told, [CAUSE.programLanded], 'its landing told once, however many reads')
  assert.ok(screenPassReady(device, pipeline, gate), 'landed: drawn from this image')
  assert.deepEqual(gate.told, [CAUSE.programLanded], 'a landed one read tells nothing')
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
