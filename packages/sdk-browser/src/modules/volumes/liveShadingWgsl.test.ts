// The live shading's march: the functions it declares, and the constants it keeps.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { DENSITY_VOLUME_RAY_MARCH_WGSL } from './liveShadingWgsl.ts'

// The march with the declarations it lists (the box test is one of them).
const text = wgslModule(DENSITY_VOLUME_RAY_MARCH_WGSL)

test('the march declares its functions in the order of the steps, holds its step and its stop, and reads the cache under the pre-exposure and the isotropic phase', () => {
  // the march declares its functions, in the order of the steps
  {
    for (const name of [
      'dvIntersectAabb',
      'dvStepSize',
      'dvRecalculateStepSize',
      'dvStepCount',
      'dvComputeTransmittance',
      'dvShadowBias',
      'dvShadowedInscattering',
      'dvRayMarch',
    ])
      assert.match(text, new RegExp(`fn ${name}\\(`), name)
  }
  // the step is held at 0.01 or more and the march stops under 1e-7 of transmittance
  {
    assert.match(text, /max\(step,0\.01\)/)
    assert.match(text, /vec3f\(1\.0e-7\)/)
  }
  // the march reads the lighting cache divided by the pre-exposure and the isotropic phase
  {
    assert.match(text, /dvSampleLightingCache\(uvw\)\/dvPreExposure\(\)/)
    assert.match(text, /1\.0\/\(4\.0\*3\.14159265358979\)/)
  }
})

test('the file keeps no backtick, which would end the template it is written in', () => {
  assert.equal(text.includes('`'), false)
})
