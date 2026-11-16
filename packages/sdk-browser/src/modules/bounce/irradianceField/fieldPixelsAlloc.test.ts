// The irradiance field's gather of the pixels (`encodeFieldPixels`) creates nothing at an image once
// its kernels landed and its resources are made: the gather kept by numbers, its words, the field's
// occlusion and the lighting's words written over — measured as the optimiser compiles it, escape
// analysis off, on a process of its own (`heapGrowth.fixture.ts`, imported first).
import { grown, SAMPLES } from '../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { screenProbeSettings } from '../../../../../sdk-core/src/bounce/screenProbeOptions.fixture.ts'
import { encodeFieldPixels } from './cache.ts'
import { silentEncoder, tileRuntime, turn } from '../screen/tileRuntime.fixture.ts'

test('an image of the field’s gather of the pixels creates nothing', async () => {
  const options = { screenProbes: 'ultra', finalGatherMethod: 'irradianceField' } as const
  const { rt, device, silence } = tileRuntime(options)
  const settings = screenProbeSettings(options)
  const view = rt.gpu.surfaces!.views()[0]!
  const buffer = rt.lights.buffer!
  const probes = {
    cache: { views: { final: view, light: settings.cache.light } },
    uniform: buffer,
    table: view,
    adaptive: { probes: buffer, misses: buffer, slots: buffer },
  }
  const maps = { views: { irradiance: view, occlusion: view, valid: buffer } }
  Object.assign(rt.bounce, { irradianceField: { probes, maps, settings } })
  const encoder = silentEncoder()
  // The gather's and the words' kernels, and the occlusion's, land; each image made what it makes once.
  for (let wait = 0; wait < 50; wait++) {
    encodeFieldPixels(rt, device, encoder)
    await turn()
  }
  const pixels = rt.bounce.irradianceField!.pixels
  assert.ok(pixels, 'the gather made')
  silence()
  const image = () => {
    encodeFieldPixels(rt, device, encoder)
    if (rt.bounce.irradianceField!.pixels !== pixels) throw new Error('made again')
  }
  image()
  const bytes = grown(image, [image, encodeFieldPixels]) / SAMPLES
  assert.ok(bytes < 1, `${bytes} bytes an image`)
})
