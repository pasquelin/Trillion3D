// The writer of the lighting's indirect words swapped in (`writeIndirectWords`): started at the
// first image that writes, asked for the session's first image, which waits for it; after it no
// frame does — the lighting takes the sky light's irradiance until it lands —, a page's read waits
// for it and its landing draws the view again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { gatedDevice } from '../../deferred/gatedDevice.fixture.ts'
import {
  noteFirstImage,
  pipelinesCompiling,
  swapsSettled,
  type LandingGate,
} from '../../deferred/compileLedger.ts'
import { CAUSE } from '../../../diagnostic/why/names.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { writeIndirectWords, type IndirectSource } from './indirectWords.ts'

/** An image that writes the words of a source of amounts, its frame gate keeping what it is told:
 *  whether it wrote. Its runtime holds surfaces, so the writer alone may stop it. */
function writer(device: GPUDevice) {
  const told: number[] = []
  const gate: LandingGate = { resourcesChanged: (cause) => void told.push(cause) }
  const rt = { gpu: { surfaces: {} }, run: { frame: 1, gate } } as unknown as WebgpuPagesRuntime
  const source = { openBent: false } as IndirectSource
  const image = () => writeIndirectWords(rt, device, {} as GPUCommandEncoder, source)
  return { image, told }
}

test("the words' writer made after the session's first image holds no frame: the sky light's irradiance until it lands, a page's read waiting for it and its landing drawing the view again", async () => {
  const { device, land } = gatedDevice()
  const { image, told } = writer(device)
  noteFirstImage(device)
  // Was: asked at its making and read by `get`, the frames held on it.
  assert.equal(image(), false, 'compiling: no words written')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for it')
  assert.ok(swapsSettled(device), "a page's read waits for it")
  await land()
  assert.deepEqual(told, [CAUSE.programLanded], 'its landing draws the view again, once')
  assert.equal(swapsSettled(device), undefined, 'nothing left for a read to wait for')
})

test("the session's first image waits for the words' writer", async () => {
  const { device, land } = gatedDevice()
  const { image, told } = writer(device)
  assert.equal(image(), false)
  assert.equal(pipelinesCompiling(device), true, 'the first image is built with the words')
  await land()
  assert.equal(pipelinesCompiling(device), false)
  assert.equal(told.length, 0, 'no image drew without it: nothing to draw again')
})
