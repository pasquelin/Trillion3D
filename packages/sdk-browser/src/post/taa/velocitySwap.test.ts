// The velocity stage's flat program swapped in (`askVelocity`, `programSwapped`): an image that
// draws flat while its displaced set compiles, after the session's first image, holds no frame on
// it. The stage draws its vectors with the program it drew with until the flat one lands, which
// then replaces it; where no program landed yet, it measures none (`velocityPass`).
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  noteFirstImage,
  pipelinesCompiling,
  programSwapped,
} from '../../lighting/deferred/compileLedger.ts'
import { gatedDevice } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { NO_WPO } from '../../materials/graph/wpoProgram.ts'
import { taaInputs } from './frame.fixture.ts'
import { askVelocityProgram, createVelocity, velocityProgram } from './velocity.ts'

/** The frame gate a swapped-in program's landing is told to. */
const gate = { resourcesChanged() {} }

/** The programs `encoder`'s passes set, in order: the displaced stage, the flat one. */
function programsSet(encoder: GPUCommandEncoder) {
  const seen: string[] = []
  const begin = encoder.beginComputePass.bind(encoder)
  encoder.beginComputePass = (descriptor) => {
    const pass = begin(descriptor)
    const set = pass.setPipeline.bind(pass)
    pass.setPipeline = (pipeline) => {
      const { constants } = pipeline as unknown as { constants?: Record<string, number> }
      seen.push(constants?.DISPLACED ? 'displaced' : 'flat')
      set(pipeline)
    }
    return pass
  }
  return seen
}

/** A stage of `device` over a 8 × 4 grid, and an image of it: whether it measured, by what. */
function stageOf(device: GPUDevice) {
  const velocity = createVelocity(device)
  velocity.ensure(8, 4)
  return (tessellated: boolean) => {
    const encoder = device.createCommandEncoder()
    const set = programsSet(encoder)
    return { drawn: velocity.encode(encoder, taaInputs(), [8, 4], tessellated), set }
  }
}

test('a flat program swapped in holds no frame while it compiles: the vectors are drawn by the program drawn before until it lands', async () => {
  const { device, land } = gatedDevice()
  const image = stageOf(device)
  // Before the session's first image the image tessellates: the displaced program is asked, the
  // first image waiting for it.
  void askVelocityProgram(device, true)
  await land()
  assert.deepEqual(image(true), { drawn: true, set: ['displaced'] })
  // After it a displaced surface joins: the image draws flat while its set compiles, the flat
  // program swapped in.
  noteFirstImage(device)
  const { flat } = velocityProgram(device, NO_WPO)
  programSwapped(device, flat, gate)
  assert.equal(flat.pending, true, 'the flat program compiles')
  assert.deepEqual(image(false), { drawn: true, set: ['displaced'] }, 'drawn as before')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for it')
  await land()
  assert.deepEqual(image(false), { drawn: true, set: ['flat'] }, 'replaced once it landed')
})

test('a stage whose one program is swapped in measures no vector while it compiles, and holds no frame', async () => {
  const { device, land } = gatedDevice()
  const image = stageOf(device)
  noteFirstImage(device)
  programSwapped(device, velocityProgram(device, NO_WPO).flat, gate)
  assert.deepEqual(image(false), { drawn: false, set: [] }, 'no program landed: nothing drawn')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for it')
  await land()
  assert.deepEqual(image(false), { drawn: true, set: ['flat'] })
})
