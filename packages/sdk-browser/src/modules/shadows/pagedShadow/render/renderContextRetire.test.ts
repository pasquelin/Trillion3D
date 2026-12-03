// The raster's context made again on the same device during an image's encode — another page group,
// set layout or graph outputs (`pagedShadowRenderContext`) — keeps its lists and retires its old dummy
// target, zero bias and classic atlas: destroyed once that image is submitted, where they were
// destroyed at once while its commands might still bind them. The atlas's texture and second sort's
// buffers are retired one by one, each with its own bytes: where a wrapper declared them all and its
// destroy retired the sort's buffers once more, they outlived the submit behind the next image's
// encoder, counted retiring a second time.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuDeviceLedger } from '../../../../gpu/core/deviceLedger.ts'
import { destroyRetired, openEncoder } from '../../../../gpu/core/frameRetire.ts'
import { sunSet } from '../traversal/traversal.fixture.ts'
import { pagedShadowRenderContext } from './renderPipes.ts'
import { createAtlasRaster } from '../../classic/atlas/atlasRaster.ts'

const LIMIT = 1 << 30

test('a context made again during an image retires its target, zero bias and atlas until its submit', () => {
  const { fake, res, raster } = sunSet()
  const { device } = fake
  const ledger = installGpuDeviceLedger(device, { limit: () => LIMIT })
  const first = pagedShadowRenderContext(res, device, raster.scene.pageLayout, raster.scene.rasters)
  const { pageLayout, rasters } = raster.scene
  const atlas = createAtlasRaster(device, res.layout, pageLayout, rasters)
  const depth = device.createTexture({
    size: [8, 8, 2],
    format: 'depth32float',
    usage: GPUTextureUsage.RENDER_ATTACHMENT,
  })
  const buffer = (size: number) => device.createBuffer({ size, usage: GPUBufferUsage.STORAGE })
  const sort = { sorted: buffer(256), counts: buffer(64), draws: buffer(32) }
  atlas.texture = { texture: depth } as never
  atlas.sortBuffers = { ...sort, sortedBytes: 256, buckets: 1 }
  first.atlas = atlas
  const { targetTexture, noBias, buffers } = first
  const encoder = openEncoder(device, () => device.createCommandEncoder())
  // Another page group: the context is made again within the image encoded.
  const next = pagedShadowRenderContext(res, device, {} as GPUBindGroupLayout, raster.scene.rasters)
  assert.notEqual(next, first)
  assert.equal(next.buffers, buffers, 'its lists kept')
  const destroyed = () =>
    [targetTexture, noBias, depth, sort.sorted, sort.counts, sort.draws].map((made) =>
      fake.destroyed.includes(made as never),
    )
  destroyRetired(device)
  assert.deepEqual(destroyed(), Array(6).fill(false), 'the image encoded may still bind them')
  // The next image's encoder is open when the first is submitted.
  openEncoder(device, () => device.createCommandEncoder())
  destroyRetired(device, encoder)
  assert.deepEqual(destroyed(), Array(6).fill(true), 'destroyed after its submit')
  assert.equal(ledger.room, LIMIT - ledger.bytes, 'nothing counted retiring past their destroy')
})
