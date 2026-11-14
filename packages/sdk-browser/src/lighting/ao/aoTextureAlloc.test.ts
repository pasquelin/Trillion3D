// The occlusion's texture an image hands the strands' darkening is found by a loop over the view's
// plan (`aoTextureNamed`), with nothing allocated — where each image searched it with a closure.
// Measured as the optimiser compiles it, escape analysis off, on a process of its own
// (`heapGrowth.fixture.ts`, imported first): an object made an image weighs sixteen bytes at least.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { aoTextureNamed, type AoViewSpec } from './view.ts'

test('the occlusion’s texture is found in its view’s plan with nothing allocated; a plan without one has none', () => {
  const texture = (name: string) => ({ name, size: [8, 8], format: 'r8unorm', storage: true })
  const spec = {
    textures: [texture('depth'), texture('normals'), texture('ao')],
    passes: 2,
    paramBytes: 64,
  } as unknown as AoViewSpec
  const ao = aoTextureNamed(spec, 'ao')
  assert.equal(ao, spec.textures[2])
  assert.equal(aoTextureNamed({ ...spec, textures: [] }, 'ao'), undefined)
  let other = 0
  const bytes = grown(() => {
    if (aoTextureNamed(spec, 'ao') !== ao) other++
  }, [aoTextureNamed])
  assert.equal(other, 0, 'the same texture at every image')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})
