// The lit front layer's surface is its normals and flags copied next to the base colour its pass wrote (`FrontLayer.surfaceFrom`,
// `copyIntoSurface`): every copy's source allows a copy from it, every destination a copy into it — where the normals and the flags
// were drawn and bound alone, the device refused the copy and was lost (#1679, on develop too).
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { frontLayerRig } from './frontDepth.fixture.ts'

installGpuGlobals()

test("every copy the lit layer's surface is made by is allowed by its source's and its destination's usage", () => {
  const { layer, bytes, front } = frontLayerRig()
  // The lit layer's pass (outputs 3): its surface made, then written from it.
  layer.begin(1, front, 3, bytes)
  const copies: [GPUTexture, GPUTexture][] = []
  const encoder = {
    copyTextureToTexture: (from: GPUTexelCopyTextureInfo, into: GPUTexelCopyTextureInfo) =>
      void copies.push([from.texture, into.texture]),
  } as unknown as GPUCommandEncoder
  layer.surfaceFrom(encoder)
  assert.equal(copies.length, 2, 'the normals and the flags')
  for (const [from, into] of copies) {
    assert.ok(from.usage & GPUTextureUsage.COPY_SRC, `${from.format}: a copy from it allowed`)
    assert.ok(into.usage & GPUTextureUsage.COPY_DST, `${into.format}: a copy into it allowed`)
  }
})
