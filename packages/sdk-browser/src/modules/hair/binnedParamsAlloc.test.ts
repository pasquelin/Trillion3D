// The parameters block of the strands' compute raster, sent at every image that draws it (`sendHairBinnedParams`), is written
// into words the module holds and handed to the queue, which copies them: where each image made a new array of its words.
// Measured as the optimiser compiles it, escape analysis off, on a process of its own (`heapGrowth.fixture.ts`, imported
// first): an array made an image weighs a hundred bytes at least.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { sendHairBinnedParams, type HairBinned } from './binnedRasterPass.ts'
import {
  HAIR_RASTER_DEFAULTS,
  HAIR_RASTER_PARAM_WORDS,
  hairRasterGeometry,
  hairRasterPlan,
  writeHairRasterParams,
} from './rasterModes.ts'

test('the raster’s parameters sent again allocate nothing, the image’s words written', () => {
  const plan = hairRasterPlan(HAIR_RASTER_DEFAULTS)
  const size = [1920, 1080] as const
  const geometry = hairRasterGeometry(HAIR_RASTER_DEFAULTS, plan, size, 4096, 1 << 27)
  const params = {} as GPUBuffer
  const binned = { geometry, params } as unknown as HairBinned
  let sent: unknown, to: unknown
  const device = {
    queue: {
      writeBuffer(buffer: GPUBuffer, _offset: number, data: Uint32Array) {
        to = buffer
        sent = data
      },
    },
  } as unknown as GPUDevice
  sendHairBinnedParams(device, binned, plan, size)
  const expected = new Uint32Array(HAIR_RASTER_PARAM_WORDS)
  writeHairRasterParams(expected, geometry, plan, size)
  assert.equal(to, params, 'the block of the set')
  assert.deepEqual(sent, expected, 'the image’s words')
  const first = sent
  let other = 0
  const bytes = grown(() => {
    sendHairBinnedParams(device, binned, plan, size)
    if (sent !== first) other++
  }, [sendHairBinnedParams, writeHairRasterParams])
  assert.equal(other, 0, 'the same words at every image')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})
