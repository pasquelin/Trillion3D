// What a shadow set's parts hold on the device is counted as their textures and buffers say, so the
// budget counts what freeing them gives back: the raster's context with its zero bias and the
// classic maps' depth atlas and its second sort's buffers (`pagedShadowReleaseContext` frees them, the count
// left them out), and the water's sun mask by its own format (it was counted 4 bytes a texel by
// hand).
import test from 'node:test'
import assert from 'node:assert/strict'
import type { PagedShadowResources } from './resources.ts'
import { pagedShadowProjectionHeldBytes, pagedShadowRenderContextBytes } from './setHeld.ts'

/** A made texture as it says itself. */
const texture = (format: GPUTextureFormat, width: number, height: number, layers = 1) =>
  ({
    ...{ format, width, height, depthOrArrayLayers: layers },
    ...{ mipLevelCount: 1, sampleCount: 1, dimension: '2d' },
  }) as GPUTexture
const buffer = (size: number) => ({ size }) as GPUBuffer

test("the raster's context counts its zero bias and the classic maps' depth atlas with its sort", () => {
  const context = {
    targetTexture: texture('r32float', 1, 1),
    noBias: buffer(16),
    buffers: { sorted: buffer(1000) },
  }
  const res = { render: context } as unknown as PagedShadowResources
  assert.equal(pagedShadowRenderContextBytes(res), 4 + 16 + 1000)
  Object.assign(context, {
    atlas: {
      texture: { texture: texture('depth32float', 64, 32, 3) },
      sortBuffers: { sorted: buffer(256), counts: buffer(64), draws: buffer(32) },
    },
  })
  assert.equal(pagedShadowRenderContextBytes(res), 4 + 16 + 1000 + 64 * 32 * 3 * 4 + 256 + 64 + 32)
})

test("the water's sun mask counts its own format's bytes", () => {
  const res = { projection: { water: { mask: texture('r16float', 8, 4, 2) } } }
  assert.equal(
    pagedShadowProjectionHeldBytes(res as unknown as PagedShadowResources),
    8 * 4 * 2 * 2,
  )
})
