// The writer of the lighting's indirect words swapped in (`writeIndirectWords`): started at the
// first image that writes, no frame waiting for it, the session's first one included (#1677) — the
// lighting takes the sky light's irradiance until it lands —, a page's read waits for it and its
// landing draws the view again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { gatedDevice, tellingGate } from '../../deferred/gatedDevice.fixture.ts'
import { swappedAfterFirstImage } from '../../deferred/swapIn.fixture.ts'
import { noteFirstImage } from '../../deferred/compileLedger.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { writeIndirectWords, type IndirectSource } from './indirectWords.ts'

/** An image that writes the words of a source of amounts, its frame gate keeping what it is told:
 *  whether it wrote. Its runtime holds surfaces, so the writer alone may stop it. */
function writer(device: GPUDevice) {
  const gate = tellingGate()
  const { told } = gate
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
  await swappedAfterFirstImage(device, told, land, 1)
})

test("the session's first image does not wait for the words' writer either: swapped in the same way", async () => {
  const { device, land } = gatedDevice()
  const { image, told } = writer(device)
  assert.equal(image(), false, 'compiling: no words written')
  await swappedAfterFirstImage(device, told, land, 1)
})
