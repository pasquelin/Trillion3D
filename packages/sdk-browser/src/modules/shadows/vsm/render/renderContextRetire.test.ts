// The raster's context made again on the same device during an image's encode — another page group,
// set layout or graph outputs (`vsmRenderContext`) — keeps its lists and retires its old dummy
// target, zero bias and classic atlas: destroyed once that image is submitted, where they were
// destroyed at once while its commands might still bind them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { destroyRetired, openEncoder } from '../../../../gpu/core/frameRetire.ts'
import { sunSet } from '../traversal/traversal.fixture.ts'
import { vsmRenderContext } from './renderPipes.ts'
import type { AtlasRaster } from '../../classic/atlas/atlasRaster.ts'

test('a context made again during an image retires its target, zero bias and atlas until its submit', () => {
  const { fake, res, raster } = sunSet()
  const { device } = fake
  const first = vsmRenderContext(res, device, raster.scene.pageLayout, raster.scene.rasters)
  const gone: string[] = []
  first.atlas = { destroy: () => void gone.push('atlas') } as AtlasRaster
  const { targetTexture, noBias, buffers } = first
  const encoder = openEncoder(device, () => device.createCommandEncoder())
  // Another page group: the context is made again within the image encoded.
  const next = vsmRenderContext(res, device, {} as GPUBindGroupLayout, raster.scene.rasters)
  assert.notEqual(next, first)
  assert.equal(next.buffers, buffers, 'its lists kept')
  const destroyed = () => [
    fake.destroyed.includes(targetTexture as never),
    fake.destroyed.includes(noBias as never),
    gone.includes('atlas'),
  ]
  destroyRetired(device)
  assert.deepEqual(destroyed(), [false, false, false], 'the image encoded may still bind them')
  destroyRetired(device, encoder)
  assert.deepEqual(destroyed(), [true, true, true], 'destroyed after its submit')
})
