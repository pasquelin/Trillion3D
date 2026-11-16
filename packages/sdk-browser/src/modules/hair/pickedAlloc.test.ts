// What an image of the strands picks its programs and its table by, found as they were, is compared
// in place: the compute raster's plan written into the image's record and compared field by field
// with the copy its programs keep (`hairRasterPlan`, `sameRasterPlan`), where each image made the
// plan, its lists and a key of texts to compare; and the scattering table kept while the settings
// it was made for stand (`ensureHairTable`, `hairLutFor`), where each image wrote two keys. Measured
// as the optimiser compiles it, escape analysis off, on a process of its own
// (`heapGrowth.fixture.ts`, imported first): an object made an image weighs sixteen bytes at least.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  blankRasterPlan,
  copyRasterPlan,
  HAIR_RASTER_DEFAULTS,
  hairRasterPlan,
  sameRasterPlan,
} from './rasterModes.ts'
import { ensureHairTable } from './frame.ts'
import { hairLutFor } from './hairLutPass.ts'
import type { HairViewGpu } from './viewGpu.ts'

test("the raster's plan written again and found the same allocates nothing", () => {
  // The plan of the most lists: the classification's two, drawn a thread a segment.
  const settings = { ...HAIR_RASTER_DEFAULTS, classification: true, naive: true }
  const image = blankRasterPlan()
  const held = copyRasterPlan(hairRasterPlan(settings, image))
  let other = 0
  const bytes = grown(() => {
    if (!sameRasterPlan(held, hairRasterPlan(settings, image))) other++
  }, [hairRasterPlan, sameRasterPlan])
  assert.equal(other, 0, 'the same plan at every image')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})

test("the strands' scattering table found for the image's settings is kept, allocating nothing", () => {
  const settings = { angles: 64, roughnesses: 64, absorptions: 17, sampleScale: 1 }
  const lut = { settings: { ...settings, absorptions: 16 } }
  const view = { inputs: { surfaces: {}, lut: settings }, lut } as unknown as HairViewGpu
  // Neither is read: a table found makes nothing.
  const device = {} as GPUDevice,
    encoder = {} as GPUCommandEncoder
  const bytes = grown(() => ensureHairTable(device, encoder, view), [ensureHairTable, hairLutFor])
  assert.equal(view.lut, lut, 'the table kept')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})
